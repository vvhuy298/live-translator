#!/usr/bin/env node
import "dotenv/config";
import { createRequire } from "module";
import path from "path";
import { existsSync } from "fs";
import { fileURLToPath } from "url";
import { startSystemCapture } from "../src/audio/capture.js";

if (!process.env.FFMPEG_PATH) {
  try {
    const require = createRequire(import.meta.url);
    process.env.FFMPEG_PATH = require("ffmpeg-static");
  } catch {}
}

if (!process.env.AUDIOCAP_PATH) {
  const base = path.dirname(fileURLToPath(new URL("../src/server.js", import.meta.url)));
  const candidates = process.platform === "darwin"
    ? [
        path.join(base, "../swift-audiocap/.build/apple/Products/Release/audiocap"),
        path.join(base, "../swift-audiocap/.build/release/audiocap"),
        path.join(base, "../audiocap-bin/mac/audiocap"),
      ]
    : process.platform === "win32"
    ? [
        path.join(base, "../wasapi-audiocap/bin/Release/net8.0/win-x64/publish/audiocap.exe"),
        path.join(base, "../audiocap-bin/win/audiocap.exe"),
      ]
    : [];
  const found = candidates.find(existsSync);
  if (found) process.env.AUDIOCAP_PATH = found;
}

const seconds = Number(process.argv[2]) || 3;
const sampleRate = Number(process.env.MEETING_AUDIO_SAMPLE_RATE) || 24000;
const chunkMs = Number(process.env.MEETING_AUDIO_CHUNK_MS) || 40;
const expectedMinBytes = Math.floor(sampleRate * 2 * Math.max(1, seconds) * 0.05);
const capture = startSystemCapture({ sampleRate, chunkMs });

let bytes = 0;
let failed = false;

function fail(message) {
  if (failed) return;
  failed = true;
  console.error("FAIL system audio capture");
  console.error(message);
  if (message === "SCREEN_RECORDING_PERMISSION_DENIED") {
    console.error("Grant Screen Recording permission to Terminal/iTerm for CLI checks, or to Live Translator for the packaged app, then restart the process.");
  }
  try { capture.stop(); } catch {}
  process.exitCode = 1;
}

capture.stream.on("data", (chunk) => {
  bytes += chunk.length;
});

capture.onError((err) => {
  fail(err.message);
});

capture.process.on("exit", () => {
  if (failed) return;
  if (bytes < expectedMinBytes) {
    fail(`Captured only ${bytes} bytes. Play audible system audio and retry.`);
    return;
  }
  console.log("PASS system audio capture");
  console.log(`seconds=${seconds}`);
  console.log(`sampleRate=${sampleRate}`);
  console.log(`bytes=${bytes}`);
});

setTimeout(() => {
  if (!failed) capture.stop();
}, seconds * 1000);
