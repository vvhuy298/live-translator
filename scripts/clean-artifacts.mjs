import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARTIFACTS = [
  "dist",
  "release",
  "release-audit",
  "ffmpeg-bin",
  ".playwright-mcp",
  ".serena",
  "build/icon.iconset",
  "build/icons",
];

const removed = [];

for (const relativePath of ARTIFACTS) {
  const fullPath = path.join(ROOT, relativePath);
  if (!fs.existsSync(fullPath)) continue;
  fs.rmSync(fullPath, { recursive: true, force: true });
  removed.push(relativePath);
}

console.log(`removed=${removed.length ? removed.join(",") : "none"}`);
