#!/usr/bin/env node
import "dotenv/config";
import { spawnSync } from "child_process";

const REQUIRED_ENV_KEYS = [
  "OPENAI_REALTIME_TRANSLATE_MODEL",
  "MEETING_SOURCE_LANGUAGE",
  "MEETING_TARGET_LANGUAGE",
];

const results = [];

function record(level, name, details = "") {
  results.push({ level, name, details });
}

function pass(name, details = "") { record("PASS", name, details); }
function warn(name, details = "") { record("WARN", name, details); }
function fail(name, details = "") { record("FAIL", name, details); }

function timeoutSignal(ms = 1500) {
  return AbortSignal.timeout(ms);
}

function nodeVersionOk(version) {
  const [major, minor] = version.replace(/^v/, "").split(".").map(Number);
  return major > 20 || (major === 20 && minor >= 19);
}

function normalizeUrl(url) {
  return String(url || "").replace(/\/$/, "");
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: "no-store", signal: timeoutSignal() });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { res, data, text };
}

function discoverListenPorts() {
  if (process.platform === "win32") return [];
  const out = spawnSync("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (out.status !== 0 || !out.stdout) return [];
  const ports = new Set();
  for (const line of out.stdout.split(/\r?\n/)) {
    if (!/\bnode\b|\bElectron\b|Live Translator|vite/i.test(line)) continue;
    const match = line.match(/TCP\s+(?:127\.0\.0\.1|\*|\[?::1\]?):(\d+)\s+\(LISTEN\)/);
    if (match) ports.add(Number(match[1]));
  }
  return [...ports].filter((port) => port > 0 && port < 65536);
}

async function findBackend(candidates) {
  for (const baseUrl of candidates) {
    try {
      const { res, data } = await fetchJson(`${baseUrl}/api/settings`);
      if (res.ok && data && typeof data === "object" && "transcriptionEngine" in data) {
        return { baseUrl, data };
      }
    } catch {}
  }
  return null;
}

async function checkCors(baseUrl, devOrigin) {
  try {
    const local = await fetch(`${baseUrl}/api/settings`, {
      method: "OPTIONS",
      headers: {
        Origin: devOrigin,
        "Access-Control-Request-Method": "GET",
      },
      signal: timeoutSignal(),
    });
    const localOrigin = local.headers.get("access-control-allow-origin");
    if (local.status === 204 && localOrigin === devOrigin) {
      pass("local CORS origin allowed", devOrigin);
    } else {
      fail("local CORS origin allowed", `status=${local.status} acao=${localOrigin || ""}`);
    }

    const evil = await fetch(`${baseUrl}/api/settings`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://evil.example",
        "Access-Control-Request-Method": "GET",
      },
      signal: timeoutSignal(),
    });
    const evilOrigin = evil.headers.get("access-control-allow-origin");
    if (!evilOrigin) {
      pass("non-local CORS origin rejected");
    } else {
      fail("non-local CORS origin rejected", `acao=${evilOrigin}`);
    }
  } catch (err) {
    fail("CORS check", err.message);
  }
}

async function main() {
  if (nodeVersionOk(process.version)) pass("Node version", process.version);
  else fail("Node version", `${process.version}; require >=20.19.0`);

  for (const key of REQUIRED_ENV_KEYS) {
    if (process.env[key]) pass(`env ${key} set`);
    else fail(`env ${key} set`);
  }
  if (process.env.OPENAI_API_KEY) {
    pass("env OPENAI_API_KEY set");
  } else {
    warn("env OPENAI_API_KEY missing", "using Settings UI key is also supported");
  }
  if (process.env.TRANSCRIPTION_ENGINE === "openai-realtime-translate" || process.env.OPENAI_REALTIME_TRANSLATE_MODEL) {
    pass("env selects OpenAI realtime translate");
  } else {
    fail("env selects OpenAI realtime translate");
  }

  const { loadSettings } = await import("../src/storage/settings.js");
  const settings = loadSettings();
  if (settings.transcriptionEngine === "openai-realtime-translate") {
    pass("runtime engine", settings.transcriptionEngine);
  } else {
    fail("runtime engine", settings.transcriptionEngine);
  }
  if (settings.openaiRealtimeModel === "gpt-realtime-translate") {
    pass("runtime translate model", settings.openaiRealtimeModel);
  } else {
    fail("runtime translate model", settings.openaiRealtimeModel || "");
  }
  if (settings.openaiApiKey) pass("runtime OpenAI key present", "masked by API");
  else fail("runtime OpenAI key present");

  const backendPort = Number(process.env.PORT) || 3333;
  const configuredBackend = normalizeUrl(process.env.VITE_BACKEND_URL || `http://127.0.0.1:${backendPort}`);
  const devPort = Number(process.env.VITE_DEV_PORT) || 5173;
  const devOrigin = `http://localhost:${devPort}`;

  const candidates = new Set([
    configuredBackend,
    `http://127.0.0.1:${backendPort}`,
    `http://127.0.0.1:3333`,
    ...discoverListenPorts().map((port) => `http://127.0.0.1:${port}`),
  ]);

  let configuredOk = false;
  try {
    const { res, data } = await fetchJson(`${configuredBackend}/api/settings`);
    configuredOk = res.ok && data && typeof data === "object";
    if (configuredOk) pass("configured backend reachable", configuredBackend);
    else fail("configured backend reachable", `${configuredBackend} status=${res.status}`);
  } catch (err) {
    fail("configured backend reachable", `${configuredBackend} ${err.message}`);
  }

  const liveBackend = await findBackend([...candidates]);
  if (liveBackend) {
    if (!configuredOk && liveBackend.baseUrl !== configuredBackend) {
      warn("live backend found on different port", liveBackend.baseUrl);
    }
    if (!settings.openaiApiKey && !liveBackend.data.openaiApiKey) {
      warn("API masks OpenAI key", "no OpenAI key configured");
    } else if (liveBackend.data.openaiApiKey && /^••••/.test(liveBackend.data.openaiApiKey)) {
      pass("API masks OpenAI key");
    } else {
      fail("API masks OpenAI key");
    }
    await checkCors(liveBackend.baseUrl, devOrigin);
  } else {
    fail("live backend discovery");
  }

  try {
    const frontend = await fetch(`http://127.0.0.1:${devPort}/api/settings`, {
      cache: "no-store",
      signal: timeoutSignal(),
    });
    if (frontend.ok) pass("running Vite API proxy", `status=${frontend.status}`);
    else fail("running Vite API proxy", `status=${frontend.status}; restart Vite or set VITE_BACKEND_URL`);
  } catch {
    warn("running Vite API proxy", `frontend dev server not reachable on ${devPort}`);
  }

  for (const result of results) {
    console.log(`${result.level} ${result.name}${result.details ? ` (${result.details})` : ""}`);
  }

  if (results.some((result) => result.level === "FAIL")) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`FAIL doctor runtime (${err.message})`);
  process.exit(1);
});
