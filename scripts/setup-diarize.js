/**
 * CLI wrapper for the same diarization setup used by the Settings UI.
 * Usage: npm run setup:diarize
 */

import { runDiarizeSetup } from "../src/local/diarize-setup.js";

try {
  await runDiarizeSetup((line) => console.log(line));
} catch (err) {
  console.error(err.message || err);
  process.exit(1);
}
