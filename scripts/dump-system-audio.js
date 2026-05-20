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

const seconds = Number(process.argv[2]) || 10;
const sampleRate = Number(process.env.MEETING_AUDIO_SAMPLE_RATE) || 24000;
const chunkMs = Number(process.env.MEETING_AUDIO_CHUNK_MS) || 40;
const capture = startSystemCapture({ sampleRate, chunkMs });

capture.onError((err) => {
  process.stderr.write(`${err.message}\n`);
  process.exitCode = 1;
});

capture.stream.pipe(process.stdout);

setTimeout(() => {
  capture.stop();
}, seconds * 1000);

capture.process.on("exit", () => {
  process.stdout.end();
});
