import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createSession } from "../src/openai/realtime-translate-session.js";

const SOFT_FINAL_MS = 1200;
const ORIGINAL_GRACE_MS = 1500;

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

test("Fix1: keeps the Japanese original when translation .done arrives before Whisper transcript (waits grace)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const utts = [];
  session.onUtterance((u) => utts.push(u));
  await connect(session, socket);
  ev(socket, "session.updated");

  // Translation streams and completes first; Whisper original has not arrived yet.
  ev(socket, "response.output_text.delta", { delta: "Xin chào tất cả mọi người." });
  ev(socket, "response.output_text.done", { text: "Xin chào tất cả mọi người." });
  assert.equal(utts.length, 0, "must NOT flush yet — original still missing, within grace");

  // Whisper original arrives within the grace window.
  t.mock.timers.tick(300);
  ev(socket, "session.input_transcript.completed", { transcript: "こんにちは、皆さん。" });

  assert.equal(utts.length, 1);
  assert.equal(utts[0].originalText, "こんにちは、皆さん。", "Japanese line must be preserved");
  assert.equal(utts[0].translatedText, "Xin chào tất cả mọi người.");
});

test("Fix1: flushes best-effort (clean Vietnamese, empty JA) when Whisper never catches up within grace", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const utts = [];
  session.onUtterance((u) => utts.push(u));
  await connect(session, socket);
  ev(socket, "session.updated");

  ev(socket, "response.output_text.delta", { delta: "Cảm ơn bạn rất nhiều nhé." });
  ev(socket, "response.output_text.done", { text: "Cảm ơn bạn rất nhiều nhé." });
  assert.equal(utts.length, 0, "waiting for original during grace");

  t.mock.timers.tick(ORIGINAL_GRACE_MS); // grace lapses
  assert.equal(utts.length, 1, "grace lapsed → flush best-effort");
  assert.equal(utts[0].translatedText, "Cảm ơn bạn rất nhiều nhé.");
  assert.equal(utts[0].originalText, "", "JA empty when Whisper lagged past grace — Vietnamese still clean");
});

test("Fix2: splits into separate utterances at Vietnamese sentence punctuation instead of merging", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const utts = [];
  session.onUtterance((u) => utts.push(u));
  await connect(session, socket);
  ev(socket, "session.updated");

  // Two full-length sentences (each above MIN_COMMIT_CHARS) → split at punctuation, not merged.
  ev(socket, "session.input_transcript.delta", { delta: "これは一つ目の文です。" });
  ev(socket, "response.output_text.delta", { delta: "Đây là câu số một dài." });
  ev(socket, "session.input_transcript.delta", { delta: "これは二つ目の文です。" });
  ev(socket, "response.output_text.delta", { delta: "Đây là câu số hai dài." });

  assert.equal(utts.length, 2, "punctuation must split full-length sentences, not merge them");
  assert.equal(utts[0].translatedText, "Đây là câu số một dài.");
  assert.equal(utts[0].originalText, "これは一つ目の文です。");
  assert.equal(utts[1].translatedText, "Đây là câu số hai dài.");
  assert.equal(utts[1].originalText, "これは二つ目の文です。");
});

test("Fix2: short back-channel phrases accumulate into one line instead of fragmenting", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const utts = [];
  session.onUtterance((u) => utts.push(u));
  await connect(session, socket);
  ev(socket, "session.updated");

  // Each phrase ends in punctuation but is below MIN_COMMIT_CHARS → must NOT each become a line.
  ev(socket, "response.output_text.delta", { delta: "Ừ. " });
  ev(socket, "response.output_text.delta", { delta: "Ừm. " });
  ev(socket, "response.output_text.delta", { delta: "Thật à. " });
  assert.equal(utts.length, 0, "short phrases must accumulate, not fragment into separate lines");

  t.mock.timers.tick(SOFT_FINAL_MS); // speech pauses → safety flush
  assert.equal(utts.length, 1, "one merged utterance after the pause");
  assert.match(utts[0].translatedText, /Ừ\..*Ừm\..*Thật à\./s, "all short phrases merged into one line");
});

test("Fix2: the next sentence never merges into a prior one still awaiting its Japanese original", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const utts = [];
  session.onUtterance((u) => utts.push(u));
  await connect(session, socket);
  ev(socket, "session.updated");

  // Sentence A (full length) translation completes with no original yet → waits grace.
  ev(socket, "response.output_text.delta", { delta: "Câu A khá là dài đây nhé." });
  assert.equal(utts.length, 0);
  // Sentence B translation arrives before A's original → A commits best-effort, B starts fresh.
  ev(socket, "response.output_text.delta", { delta: "Câu B cũng dài không kém." });
  assert.equal(utts.length, 1, "A must commit before B is absorbed");
  assert.equal(utts[0].translatedText, "Câu A khá là dài đây nhé.");
  assert.equal(utts[0].originalText, "");

  t.mock.timers.tick(ORIGINAL_GRACE_MS); // B's own grace lapses
  assert.equal(utts.length, 2);
  assert.equal(utts[1].translatedText, "Câu B cũng dài không kém.", "B must not be contaminated by A");
});

test("emits a full pair immediately when both original and translation are present at .done", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const utts = [];
  session.onUtterance((u) => utts.push(u));
  await connect(session, socket);
  ev(socket, "session.updated");

  ev(socket, "session.input_transcript.delta", { delta: "テストの文章です" });
  ev(socket, "response.output_text.delta", { delta: "Đây là câu kiểm tra" }); // no punctuation yet
  assert.equal(utts.length, 0);
  ev(socket, "response.output_text.done", { text: "Đây là câu kiểm tra." }); // firm boundary, original present, long enough
  assert.equal(utts.length, 1);
  assert.equal(utts[0].originalText, "テストの文章です");
  assert.equal(utts[0].translatedText, "Đây là câu kiểm tra.");
});

test("continuous speech without punctuation still flushes on soft-final idle", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const socket = makeFakeSocket();
  const session = makeSession(socket);
  t.after(async () => await session.stop());
  const utts = [];
  session.onUtterance((u) => utts.push(u));
  await connect(session, socket);
  ev(socket, "session.updated");

  ev(socket, "session.input_transcript.delta", { delta: "無句読点のテキスト" });
  ev(socket, "response.output_text.delta", { delta: "văn bản không có dấu câu" }); // no sentence-final punctuation
  assert.equal(utts.length, 0);
  t.mock.timers.tick(SOFT_FINAL_MS);
  assert.equal(utts.length, 1, "idle soft-final must still flush");
  assert.equal(utts[0].translatedText, "văn bản không có dấu câu");
  assert.equal(utts[0].originalText, "無句読点のテキスト");
});
