/**
 * CLI wrapper for the same faster-whisper setup used by the Settings UI.
 * Usage: npm run setup:whisper -- base
 */

import { runWhisperSetup } from "../src/local/whisper-setup.js";

const modelName = process.argv[2] || process.env.WHISPER_MODEL || "base";

function onEvent(event) {
  if (event.line) {
    console.log(event.line);
    return;
  }
  if (event.progress !== undefined) {
    const parts = [`progress=${event.progress}%`];
    if (event.downloaded !== undefined && event.total !== undefined) {
      parts.push(`${event.downloaded}/${event.total}MB`);
    }
    console.log(parts.join(" "));
  }
}

try {
  await runWhisperSetup(modelName, onEvent);
  console.log(`Whisper setup complete: ${modelName}`);
} catch (err) {
  console.error(err.message || err);
  process.exit(1);
}
