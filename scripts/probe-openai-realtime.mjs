import "dotenv/config";
import WebSocket from "ws";

const apiKey = process.env.OPENAI_API_KEY;
const model = process.env.OPENAI_REALTIME_TRANSLATE_MODEL || "gpt-realtime-translate";
const transcriptionModel = process.env.OPENAI_REALTIME_TRANSCRIPTION_MODEL
  || process.env.OPENAI_REALTIME_WHISPER_MODEL
  || "gpt-realtime-whisper";
const targetLanguage = process.env.MEETING_TARGET_LANGUAGE || "vi";
const sessionEvent = process.env.OPENAI_REALTIME_TRANSLATE_SESSION_EVENT || "session.update";

if (!apiKey) {
  console.error("FAIL OPENAI_API_KEY is not set");
  process.exit(1);
}

const url = `wss://api.openai.com/v1/realtime/translations?model=${encodeURIComponent(model)}`;
const ws = new WebSocket(url, {
  headers: { Authorization: `Bearer ${apiKey}` },
});

let sawCreated = false;
let sawUpdated = false;
let closed = false;

const timeout = setTimeout(() => {
  finish(false, "timeout waiting for session.updated");
}, 15_000);

function finish(ok, detail) {
  if (closed) return;
  closed = true;
  clearTimeout(timeout);
  try { ws.close(1000, "probe done"); } catch {}
  console.log(`${ok ? "PASS" : "FAIL"} OpenAI realtime translate probe`);
  console.log(`model=${model}`);
  console.log(`transcriptionModel=${transcriptionModel}`);
  console.log(`targetLanguage=${targetLanguage}`);
  console.log(`sessionCreated=${sawCreated}`);
  console.log(`sessionUpdated=${sawUpdated}`);
  if (detail) console.log(`detail=${detail}`);
  if (!ok) process.exitCode = 1;
}

ws.on("open", () => {
  ws.send(JSON.stringify({
    type: sessionEvent,
    session: {
      audio: {
        input: {
          transcription: {
            model: transcriptionModel,
          },
        },
        output: {
          language: targetLanguage,
        },
      },
    },
  }));
});

ws.on("message", (raw) => {
  let event;
  try {
    event = JSON.parse(raw.toString());
  } catch {
    return;
  }

  if (event.type === "session.created") sawCreated = true;
  if (event.type === "session.updated") {
    sawUpdated = true;
    finish(true);
  }
  if (event.type === "error") {
    finish(false, event.error?.message || "OpenAI returned an error");
  }
});

ws.on("error", (error) => {
  finish(false, error.message);
});

ws.on("close", (code, reason) => {
  if (!closed) finish(false, `${code} ${reason?.toString?.() || ""}`.trim());
});
