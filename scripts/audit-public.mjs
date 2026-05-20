import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LEGACY_KEBAB = ["node", "trans"].join("-");
const LEGACY_COMPACT = ["node", "trans"].join("");
const LEGACY_DISPLAY = ["Node", "Trans"].join(" ");
const PUBLIC_BIND = ["0", "0", "0", "0"].join(".");

const SKIP_DIRS = new Set([
  ".git",
  ".serena",
  "node_modules",
  "dist",
  "release",
  "release-audit",
  ".playwright-mcp",
  ".claude",
  "spec",
  "ffmpeg-bin",
  "swift-audiocap/.build",
  "wasapi-audiocap/bin",
  "wasapi-audiocap/obj",
]);

const SKIP_FILES = new Set([
  ".env",
  "package-lock.json",
]);

const TEXT_EXTENSIONS = new Set([
  ".css",
  ".html",
  ".js",
  ".jsx",
  ".json",
  ".md",
  ".mjs",
  ".plist",
  ".py",
  ".swift",
  ".txt",
  ".yml",
  ".yaml",
]);

const PUBLIC_ARTIFACTS_ALLOWED = new Set([
  "build/icon-source.svg",
  "build/icon.png",
  "build/icon.icns",
  "build/icon.ico",
  "build/entitlements.mac.plist",
]);

const failures = [];

function rel(file) {
  return path.relative(ROOT, file).split(path.sep).join("/");
}

function isSkipped(relativePath) {
  if (SKIP_FILES.has(relativePath)) return true;
  const parts = relativePath.split("/");
  for (let i = 1; i <= parts.length; i += 1) {
    if (SKIP_DIRS.has(parts.slice(0, i).join("/"))) return true;
  }
  return false;
}

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relativePath = rel(fullPath);
    if (isSkipped(relativePath)) continue;
    if (entry.isDirectory()) {
      files.push(...walk(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

function isTextFile(file) {
  return TEXT_EXTENSIONS.has(path.extname(file));
}

function record(file, reason, line = null) {
  failures.push(`${rel(file)}${line ? `:${line}` : ""} ${reason}`);
}

function scanText(file) {
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split(/\r?\n/);

  lines.forEach((line, index) => {
    const lineNo = index + 1;
    const lower = line.toLowerCase();
    if (lower.includes(LEGACY_KEBAB) || lower.includes(LEGACY_COMPACT) || line.includes(LEGACY_DISPLAY)) {
      record(file, "contains legacy project name", lineNo);
    }
    if (/sk-[A-Za-z0-9_-]{20,}/.test(line)) {
      record(file, "contains OpenAI-like secret", lineNo);
    }
    if (/webSecurity\s*:\s*false|nodeIntegration\s*:\s*true|contextIsolation\s*:\s*false|shell\.openExternal\(data|eval\(|Function\(/.test(line)) {
      record(file, "contains unsafe runtime pattern", lineNo);
    }
    if (line.includes(PUBLIC_BIND)) {
      record(file, "contains public bind address", lineNo);
    }
  });
}

function assertAbsent(relativePath) {
  if (fs.existsSync(path.join(ROOT, relativePath))) {
    failures.push(`${relativePath} should not exist in clean source`);
  }
}

for (const file of walk(ROOT)) {
  const relativePath = rel(file);
  if (relativePath.startsWith("build/") && !PUBLIC_ARTIFACTS_ALLOWED.has(relativePath)) {
    record(file, "unexpected build artifact");
  }
  if (isTextFile(file)) scanText(file);
}

assertAbsent("release");
assertAbsent("release-audit");
assertAbsent("build/icon.iconset");
assertAbsent("build/icons");

const uiFiles = walk(path.join(ROOT, "client", "src")).filter(isTextFile);
for (const file of uiFiles) {
  const text = fs.readFileSync(file, "utf8");
  if (/[☀▶■⏹⏸⊕✕✗✓⚠ℹ○⟳↓→]/.test(text) || /[\p{Emoji_Presentation}\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(text)) {
    record(file, "contains icon glyph instead of lucide icon");
  }
}

if (failures.length > 0) {
  console.error("FAIL public audit");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("PASS public audit");
console.log("legacyName=false");
console.log("secretLike=false");
console.log("unsafeRuntimePattern=false");
console.log("unexpectedBuildArtifact=false");
