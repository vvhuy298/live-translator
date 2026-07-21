import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createSession } from "../src/openai/realtime-translate-session.js";

const SOFT_FINAL_MS = 1200;

function makeFakeSocket() {
  const socket = new EventEmitter();
  socket.readyState = 1; // OPEN
  socket.bufferedAmount = 0;
  socket.sent = [];
  socket.send = (msg) => {
    const parsed = JSON.parse(msg);
    socket.sent.push(parsed);
    if (parsed.type === "session.close") socket.close();
  };
  socket.ping = () => {};
  socket.terminate = () => {};
  socket.close = () => {
    socket.readyState = 3; // CLOSED
    socket.emit("close", 1000, "client stop");
  };
  return socket;
}

function makeSession(socket, opts = {}) {
  return createSession({ apiKey: "sk-test", createSocket: () => socket, ...opts });
}

function ev(socket, type, payload = {}) {
  socket.emit("message", Buffer.from(JSON.stringify({ type, ...payload })));
}

async function connect(session, socket) {
  const p = session.connect();
  socket.emit("open");
  await p;
}

test("translated output emits Vietnamese utterance with empty originalText", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const utts = [];
  const originals = [];
  session.onUtterance((u) => utts.push(u));
  session.onOriginal((o) => originals.push(o));
  await connect(session, socket);
  ev(socket, "session.updated");

  ev(socket, "response.output_text.delta", { delta: "Xin chào tất cả mọi người." });
  ev(socket, "response.output_text.done", { text: "Xin chào tất cả mọi người." });

  assert.equal(utts.length, 1);
  assert.equal(utts[0].translatedText, "Xin chào tất cả mọi người.");
  assert.equal(utts[0].originalText, "");
  assert.equal(originals.length, 0);
});

test("original input emits Japanese transcript through original callback", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const utts = [];
  const originals = [];
  session.onUtterance((u) => utts.push(u));
  session.onOriginal((o) => originals.push(o));
  await connect(session, socket);
  ev(socket, "session.updated");

  ev(socket, "session.input_transcript.delta", { delta: "こんにちは、皆さん" });
  assert.equal(originals.length, 1);
  assert.equal(originals[0].originalText, "こんにちは、皆さん");
  assert.equal(originals[0].final, false);

  ev(socket, "session.input_transcript.completed", { transcript: "こんにちは、皆さん。" });
  assert.equal(originals.length, 2);
  assert.equal(originals[1].originalText, "こんにちは、皆さん。");
  assert.equal(originals[1].final, true);
  assert.equal(utts.length, 0);
});

test("interleaved streams do not pair Vietnamese and Japanese", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const utts = [];
  const originals = [];
  session.onUtterance((u) => utts.push(u));
  session.onOriginal((o) => originals.push(o));
  await connect(session, socket);
  ev(socket, "session.updated");

  ev(socket, "response.output_text.delta", { delta: "Cảm ơn bạn rất nhiều nhé." });
  ev(socket, "response.output_text.done", { text: "Cảm ơn bạn rất nhiều nhé." });
  assert.equal(utts.length, 1);
  assert.equal(utts[0].translatedText, "Cảm ơn bạn rất nhiều nhé.");
  assert.equal(utts[0].originalText, "");
  assert.equal(originals.length, 0);

  ev(socket, "session.input_transcript.completed", { transcript: "ありがとうございます。" });
  assert.equal(originals.length, 1);
  assert.equal(originals[0].originalText, "ありがとうございます。");
  assert.equal(originals[0].final, true);
  assert.equal(utts.length, 1);
});

test("translated punctuation splits full-length sentences and short phrases still accumulate", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const utts = [];
  session.onUtterance((u) => utts.push(u));
  await connect(session, socket);
  ev(socket, "session.updated");

  // Each sentence is above MIN_COMMIT_CHARS (40) so punctuation commits it on its own line.
  ev(socket, "response.output_text.delta", { delta: "Đây là câu văn số một khá là dài để vượt ngưỡng." });
  ev(socket, "response.output_text.delta", { delta: "Đây là câu văn số hai cũng đủ dài để tách dòng." });
  assert.equal(utts.length, 2, "punctuation must split full-length sentences");
  assert.equal(utts[0].translatedText, "Đây là câu văn số một khá là dài để vượt ngưỡng.");
  assert.equal(utts[0].originalText, "");
  assert.equal(utts[1].translatedText, "Đây là câu văn số hai cũng đủ dài để tách dòng.");
  assert.equal(utts[1].originalText, "");

  ev(socket, "response.output_text.delta", { delta: "Ừ. " });
  ev(socket, "response.output_text.delta", { delta: "Ừm. " });
  ev(socket, "response.output_text.delta", { delta: "Thật à. " });
  assert.equal(utts.length, 2, "short phrases must accumulate, not fragment into separate lines");

  t.mock.timers.tick(SOFT_FINAL_MS);
  assert.equal(utts.length, 3, "one merged utterance after the pause");
  assert.match(utts[2].translatedText, /Ừ\..*Ừm\..*Thật à\./s, "all short phrases merged into one line");
  assert.equal(utts[2].originalText, "");
});

test("stop flushes both translated and original buffers", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  const utts = [];
  const originals = [];
  session.onUtterance((u) => utts.push(u));
  session.onOriginal((o) => originals.push(o));
  await connect(session, socket);
  ev(socket, "session.updated");

  ev(socket, "response.output_text.delta", { delta: "văn bản không có dấu câu" });
  ev(socket, "session.input_transcript.delta", { delta: "無句読点のテキスト" });
  assert.equal(utts.length, 0);
  assert.equal(originals.length, 1);
  assert.equal(originals[0].final, false);

  await session.stop();

  assert.equal(utts.length, 1);
  assert.equal(utts[0].translatedText, "văn bản không có dấu câu");
  assert.equal(utts[0].originalText, "");
  assert.equal(originals.length, 2);
  assert.equal(originals[1].originalText, "無句読点のテキスト");
  assert.equal(originals[1].final, true);
});

test("continuous speech without punctuation still flushes on soft-final idle", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const utts = [];
  const originals = [];
  session.onUtterance((u) => utts.push(u));
  session.onOriginal((o) => originals.push(o));
  await connect(session, socket);
  ev(socket, "session.updated");

  ev(socket, "session.input_transcript.delta", { delta: "無句読点のテキスト" });
  ev(socket, "response.output_text.delta", { delta: "văn bản không có dấu câu" }); // no sentence-final punctuation
  assert.equal(utts.length, 0);
  t.mock.timers.tick(SOFT_FINAL_MS);
  assert.equal(utts.length, 1, "idle soft-final must still flush");
  assert.equal(utts[0].translatedText, "văn bản không có dấu câu");
  assert.equal(utts[0].originalText, "");
  assert.equal(originals.length, 2, "original stream has partial and idle final");
  assert.equal(originals[1].originalText, "無句読点のテキスト");
  assert.equal(originals[1].final, true);
});
