import crypto from "crypto";
import fs from "fs";
import path from "path";
import { execFileSync, spawnSync } from "child_process";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "release-audit");
const APP_DIR = path.join(OUT_DIR, "mac-arm64", "Live Translator.app");
const RESOURCES_DIR = path.join(APP_DIR, "Contents", "Resources");

if (process.platform !== "darwin") {
  console.error("FAIL smoke:electron:mac only runs on macOS.");
  process.exit(1);
}

function run(command, args, options = {}) {
  execFileSync(command, args, {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, ...options.env },
  });
}

function output(command, args) {
  return execFileSync(command, args, { cwd: ROOT, encoding: "utf8" }).trim();
}

function outputCombined(command, args) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: "utf8" });
  if (result.error) throw result.error;
  const combined = `${result.stdout || ""}${result.stderr || ""}`.trim();
  if (result.status !== 0) throw new Error(`${command} failed:\n${combined}`);
  return combined;
}

function requirePath(file, label) {
  if (!fs.existsSync(file)) throw new Error(`${label} missing: ${path.relative(ROOT, file)}`);
  return file;
}

function requireExecutable(file, label) {
  requirePath(file, label);
  fs.accessSync(file, fs.constants.X_OK);
  return file;
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function findStaleNames(root, maxDepth = 4) {
  const oldKebab = ["node", "trans"].join("-");
  const oldCompact = ["node", "trans"].join("");
  const oldDisplay = ["Node", "Trans"].join(" ");
  const matches = [];

  function walk(dir, depth) {
    if (depth > maxDepth) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      const lowerName = entry.name.toLowerCase();
      if (lowerName.includes(oldKebab) || lowerName.includes(oldCompact) || entry.name.includes(oldDisplay)) {
        matches.push(path.relative(ROOT, fullPath));
      }
      if (entry.isDirectory()) walk(fullPath, depth + 1);
    }
  }

  walk(root, 0);
  return matches;
}

try {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });

  run("npm", ["run", "icons"]);
  run("npm", ["run", "build"]);
  run("npm", ["run", "native:electron"]);
  run("npm", ["run", "setup:ffmpeg", "--", "--mac"]);
  run("npx", [
    "electron-builder",
    "--config",
    "electron-builder.config.js",
    "--mac",
    "dir",
    "-c.directories.output=release-audit",
  ], { env: { CSC_IDENTITY_AUTO_DISCOVERY: "false" } });

  requirePath(path.join(RESOURCES_DIR, "app.asar"), "app.asar");
  requireExecutable(path.join(RESOURCES_DIR, "ffmpeg", "ffmpeg"), "ffmpeg");
  requireExecutable(path.join(RESOURCES_DIR, "audiocap", "audiocap"), "audiocap");

  const name = output("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleName", path.join(APP_DIR, "Contents", "Info.plist")]);
  const bundleId = output("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleIdentifier", path.join(APP_DIR, "Contents", "Info.plist")]);
  if (name !== "Live Translator") throw new Error(`Unexpected CFBundleName: ${name}`);
  if (bundleId !== "com.huy.livetranslator") throw new Error(`Unexpected CFBundleIdentifier: ${bundleId}`);

  const sourceIcon = path.join(ROOT, "build", "icon.icns");
  const packagedIcon = path.join(RESOURCES_DIR, "icon.icns");
  if (sha256(sourceIcon) !== sha256(packagedIcon)) throw new Error("Packaged icon does not match build/icon.icns");

  const staleNames = findStaleNames(OUT_DIR);
  if (staleNames.length > 0) throw new Error(`Stale app name found in package:\n${staleNames.join("\n")}`);

  run("codesign", ["--verify", "--deep", "--strict", "--verbose=4", APP_DIR]);
  const codeSignInfo = outputCombined("codesign", ["-dv", "--verbose=4", APP_DIR]);
  if (!codeSignInfo.includes("Signature=adhoc")) throw new Error(`Expected ad-hoc signature:\n${codeSignInfo}`);
  if (!codeSignInfo.includes("TeamIdentifier=not set")) throw new Error(`Unexpected TeamIdentifier:\n${codeSignInfo}`);

  console.log("PASS Electron mac package smoke");
  console.log("app.asar=true");
  console.log("ffmpeg=true");
  console.log("audiocap=true");
  console.log(`bundleName=${name}`);
  console.log(`bundleId=${bundleId}`);
  console.log("iconHashMatch=true");
  console.log("codeSignatureValid=true");
  console.log("signature=adhoc");
  console.log("teamIdentifier=not-set");
} finally {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  try {
    run("npm", ["run", "native:node"]);
  } catch {
    process.exitCode = 1;
  }
}
