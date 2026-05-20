import fs from "fs";
import net from "net";
import os from "os";
import path from "path";

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function check(name, ok, details = undefined) {
  return { name, ok: Boolean(ok), ...(details ? { details } : {}) };
}

async function removeTempDir(dir) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch (err) {
      if (!["EBUSY", "EPERM", "ENOTEMPTY"].includes(err.code) || attempt === 4) throw err;
      await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
    }
  }
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "live-translator-smoke-"));

Object.assign(process.env, {
  ELECTRON: "1",
  ELECTRON_USER_DATA: tempRoot,
  HOST: "127.0.0.1",
  OPENAI_API_KEY: "sk-test-redacted",
  TRANSCRIPTION_ENGINE: "openai-realtime-translate",
  OPENAI_REALTIME_TRANSLATE_MODEL: "gpt-realtime-translate",
  OPENAI_REALTIME_TRANSCRIPTION_MODEL: "gpt-realtime-whisper",
  ENABLE_TEST_ENDPOINTS: "",
});

const results = [];
let stopServer;
let historyModule;

try {
  const serverModule = await import("../src/server.js");
  historyModule = await import("../src/storage/history.js");
  const realtimeTranslate = await import("../src/openai/realtime-translate-session.js");
  stopServer = serverModule.stopServer;

  const port = await getFreePort();
  await serverModule.startServer(port);
  const baseUrl = `http://127.0.0.1:${port}`;

  const settings = await fetch(`${baseUrl}/api/settings`, { cache: "no-store" }).then((res) => res.json());
  results.push(check(
    "settings masks OpenAI key",
    settings.openaiApiKey !== process.env.OPENAI_API_KEY && /^••••/.test(settings.openaiApiKey || ""),
  ));
  results.push(check("env selects OpenAI realtime translate", settings.transcriptionEngine === "openai-realtime-translate"));
  results.push(check("env selects translate model", settings.openaiRealtimeModel === "gpt-realtime-translate"));

  const openaiSession = realtimeTranslate.createSession({ apiKey: "sk-test-redacted", context: "ignored context" });
  results.push(check("OpenAI realtime translate ignores context prompts", !("context" in openaiSession.config)));

  const testEndpoint = await fetch(`${baseUrl}/_test/emit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  results.push(check("test endpoint disabled by default", testEndpoint.status === 404, `status=${testEndpoint.status}`));

  const badOrigin = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`, {
    headers: { Origin: "http://evil.example" },
  });
  results.push(check("Socket.IO rejects non-local Origin", badOrigin.status === 403, `status=${badOrigin.status}`));

  const localOrigin = "http://localhost:5173";
  const localSocket = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`, {
    headers: { Origin: localOrigin },
  });
  results.push(check(
    "Socket.IO allows local Origin with CORS header",
    localSocket.status === 200 && localSocket.headers.get("access-control-allow-origin") === localOrigin,
    `status=${localSocket.status} allow-origin=${localSocket.headers.get("access-control-allow-origin") || ""}`,
  ));

  for (let i = 0; i < 250; i += 1) {
    historyModule.createSession("system", "vi", "smoke");
  }

  const sessions = await fetch(`${baseUrl}/api/sessions?limit=999999&offset=-50`).then((res) => res.json());
  results.push(check("sessions list clamps limit to 200", Array.isArray(sessions) && sessions.length === 200));

  const firstId = sessions[0]?.id;
  const title = `  ${"title ".repeat(40)}  `;
  const rename = await fetch(`${baseUrl}/api/sessions/${firstId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title }),
  });
  const updated = await fetch(`${baseUrl}/api/sessions/${firstId}`).then((res) => res.json());
  results.push(check(
    "session title is trimmed and bounded",
    rename.ok && updated.title.length <= 120 && !updated.title.startsWith(" "),
  ));
} finally {
  if (stopServer) await stopServer();
  historyModule?.closeDb();
  await removeTempDir(tempRoot);
}

const failed = results.filter((result) => !result.ok);
for (const result of results) {
  console.log(`${result.ok ? "PASS" : "FAIL"} ${result.name}${result.details ? ` (${result.details})` : ""}`);
}

if (failed.length > 0) {
  process.exitCode = 1;
}
