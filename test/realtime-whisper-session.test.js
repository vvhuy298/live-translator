import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createSession } from "../src/openai/realtime-whisper-session.js";

function makeFakeSocket() {
  const socket = new EventEmitter();
  socket.readyState = 1; // WebSocket.OPEN
  socket.bufferedAmount = 0;
  socket.sent = [];
  socket.send = (msg) => {
    socket.sent.push(JSON.parse(msg));
  };
  socket.ping = () => {};
  socket.terminate = () => {};
  socket.close = () => {
    socket.readyState = 3; // WebSocket.CLOSED
    socket.emit("close", 1000, "client stop");
  };
  return socket;
}

function makeSession(socket, opts = {}) {
  return createSession({
    apiKey: "sk-test",
    createSocket: () => socket,
    ...opts,
  });
}

function serverEvent(socket, type, payload = {}) {
  socket.emit("message", Buffer.from(JSON.stringify({ type, ...payload })));
}

async function connect(session, socket) {
  const connectPromise = session.connect();
  socket.emit("open");
  await connectPromise;
}

test("does not process transcript events after stop()", async (t) => {
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  const partials = [];
  const utterances = [];
  session.onPartial((p) => partials.push(p));
  session.onUtterance((u) => utterances.push(u));

  await connect(session, socket);
  serverEvent(socket, "session.updated");

  serverEvent(socket, "conversation.item.input_audio_transcription.delta", { delta: "こんにちは" });
  assert.equal(partials.length, 1, "pre-stop delta must emit a partial");
  assert.equal(utterances.length, 0, "pre-stop delta must not finalize");

  const stopPromise = session.stop();
  socket.close();
  await stopPromise;

  const partialCountAfterStop = partials.length;
  const utteranceCountAfterStop = utterances.length;

  serverEvent(socket, "conversation.item.input_audio_transcription.delta", { delta: "さようなら" });
  serverEvent(socket, "conversation.item.input_audio_transcription.completed", { transcript: "" });

  assert.equal(partials.length, partialCountAfterStop, "delta after stop must not emit a partial");
  assert.equal(utterances.length, utteranceCountAfterStop, "completed after stop must not emit an utterance");
});

test("Finding 4: buffer is reset synchronously on .completed, before the async translation resolves", async (t) => {
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const partials = [];
  session.onPartial((p) => partials.push(p));

  await connect(session, socket);
  serverEvent(socket, "session.updated");

  serverEvent(socket, "conversation.item.input_audio_transcription.delta", { delta: "こんにちは" });
  serverEvent(socket, "conversation.item.input_audio_transcription.completed", { transcript: "こんにちは" });

  // finalizeUtterance() is fire-and-forget and awaits a real network call (Ollama) that has not
  // resolved yet at this point in the test. If the buffer were reset AFTER that await (the pre-fix
  // order), a delta arriving now would still see the stale "こんにちは" buffer. The fix resets the
  // buffer synchronously inside the .completed handler, before finalizeUtterance() is even invoked,
  // so a delta arriving right now must start a clean buffer for the next utterance.
  serverEvent(socket, "conversation.item.input_audio_transcription.delta", { delta: "さようなら" });

  const latestPartial = partials[partials.length - 1];
  assert.equal(latestPartial.originalText, "さようなら", "next utterance's buffer must not contain the finalized transcript");
});
