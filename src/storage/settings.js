import fs from "fs";
import path from "path";
import os from "os";

const CONFIG_DIR = process.env.ELECTRON_USER_DATA
  ? path.join(process.env.ELECTRON_USER_DATA, "data")
  : path.join(os.homedir(), ".live-translator");
const SETTINGS_FILE = path.join(CONFIG_DIR, "settings.json");

const SETTINGS_KEYS = [
  "audioSource",
  "micDeviceIndex",
  "systemDeviceIndex",
  "targetLanguage",
  "micTargetLanguage",
  "systemTargetLanguage",
  "micWhisperLanguage",
  "systemWhisperLanguage",
  "languageHints",
  "port",
  "sonioxApiKey",
  "openaiApiKey",
  "openaiRealtimeModel",
  "openaiWhisperModel",
  "meetingSourceLanguage",
  "meetingTargetLanguage",
  "meetingAudioSampleRate",
  "meetingAudioChunkMs",
  "enableDiarization",
  "hfToken",
  "transcriptionEngine",
  "whisperModel",
  "whisperLanguage",
  "localTranslationEngine",
  "ollamaBaseUrl",
  "ollamaModel",
  "libreTranslateUrl",
  "defaultContext",
  "defaultCustomContext",
];

export const OVERLAY_KEYS = [
  "opacity",
  "scale",
  "textAlign",
  "bgColor",
  "maxLines",
  "fontFamily",
  "finalContent",
  "partialContent",
  "translatedFontSize",
  "translatedColor",
  "originalFontSize",
  "originalColor",
];

function envString(name, fallback) {
  return process.env[name] || fallback;
}

function envInt(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function envBool(name) {
  return Boolean(process.env[name]);
}

function envEnum(name, allowed) {
  const value = process.env[name];
  return allowed.includes(value) ? value : undefined;
}

const DEFAULTS = {
  audioSource: "system",
  micDeviceIndex: null,
  systemDeviceIndex: null,
  targetLanguage: "vi",
  micTargetLanguage: null,
  systemTargetLanguage: null,
  micWhisperLanguage: "auto",
  systemWhisperLanguage: "auto",
  languageHints: ["en"],
  port: 3333,
  sonioxApiKey: null,
  openaiApiKey: null,
  openaiRealtimeModel: "gpt-realtime-translate",
  openaiWhisperModel: "gpt-realtime-whisper",
  meetingSourceLanguage: "ja",
  meetingTargetLanguage: "vi",
  meetingAudioSampleRate: 24000,
  meetingAudioChunkMs: 40,
  enableDiarization: false,
  hfToken: null,
  transcriptionEngine: "openai-realtime-translate",
  whisperModel: "base",
  whisperLanguage: "auto",
  localTranslationEngine: "none",
  ollamaBaseUrl: "http://localhost:11434",
  ollamaModel: "llama3.2",
  libreTranslateUrl: "http://localhost:5000",
  defaultContext: "none",
  defaultCustomContext: "",
  overlay: {
    opacity: 0.8,
    scale: 1,
    textAlign: "left",
    bgColor: "dark",
    maxLines: 5,
    fontFamily: "system-ui, sans-serif",
    finalContent: "both",
    partialContent: "both",
    translatedFontSize: 1,
    translatedColor: "",
    originalFontSize: 0.8,
    originalColor: "",
  },
};

function applyEnvOverrides(settings) {
  const merged = { ...settings };

  if (envBool("PORT")) merged.port = envInt("PORT", merged.port);
  if (envBool("OPENAI_API_KEY")) merged.openaiApiKey = process.env.OPENAI_API_KEY;
  if (envBool("SONIOX_API_KEY")) merged.sonioxApiKey = process.env.SONIOX_API_KEY;
  if (envBool("OPENAI_REALTIME_TRANSLATE_MODEL")) {
    merged.openaiRealtimeModel = process.env.OPENAI_REALTIME_TRANSLATE_MODEL;
    merged.transcriptionEngine = "openai-realtime-translate";
  }
  if (envBool("OPENAI_REALTIME_TRANSCRIPTION_MODEL") || envBool("OPENAI_REALTIME_WHISPER_MODEL")) {
    merged.openaiWhisperModel = envString("OPENAI_REALTIME_TRANSCRIPTION_MODEL", process.env.OPENAI_REALTIME_WHISPER_MODEL);
  }
  if (envBool("MEETING_SOURCE_LANGUAGE")) merged.meetingSourceLanguage = process.env.MEETING_SOURCE_LANGUAGE;
  if (envBool("MEETING_TARGET_LANGUAGE")) {
    merged.meetingTargetLanguage = process.env.MEETING_TARGET_LANGUAGE;
    merged.targetLanguage = process.env.MEETING_TARGET_LANGUAGE;
  }
  if (envBool("MEETING_AUDIO_SAMPLE_RATE")) merged.meetingAudioSampleRate = envInt("MEETING_AUDIO_SAMPLE_RATE", merged.meetingAudioSampleRate);
  if (envBool("MEETING_AUDIO_CHUNK_MS")) merged.meetingAudioChunkMs = envInt("MEETING_AUDIO_CHUNK_MS", merged.meetingAudioChunkMs);
  if (envBool("OLLAMA_BASE_URL")) merged.ollamaBaseUrl = process.env.OLLAMA_BASE_URL;
  if (envBool("OLLAMA_MODEL")) merged.ollamaModel = process.env.OLLAMA_MODEL;
  if (envBool("LIBRETRANSLATE_URL")) merged.libreTranslateUrl = process.env.LIBRETRANSLATE_URL;

  const engine = envEnum("TRANSCRIPTION_ENGINE", ["openai-realtime-translate", "openai-realtime-whisper", "soniox", "local-whisper"]);
  if (engine) merged.transcriptionEngine = engine;

  return merged;
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function clampNumber(value, min, max) {
  const n = finiteNumber(value);
  if (n === null) return null;
  return Math.min(max, Math.max(min, n));
}

function integerOrNull(value) {
  if (value === null || value === "") return null;
  const n = finiteNumber(value);
  return n === null ? undefined : Math.trunc(n);
}

function stringValue(value, maxLength = 512) {
  return typeof value === "string" ? value.slice(0, maxLength) : undefined;
}

function enumValue(value, allowed) {
  return allowed.includes(value) ? value : undefined;
}

function colorValue(value) {
  if (value === "") return "";
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : undefined;
}

export function sanitizeOverlaySettings(settings) {
  if (!isPlainObject(settings)) return {};
  const sanitized = {};

  if (hasOwn(settings, "opacity")) {
    const value = clampNumber(settings.opacity, 0.1, 1);
    if (value !== null) sanitized.opacity = value;
  }
  if (hasOwn(settings, "scale")) {
    const value = clampNumber(settings.scale, 0.7, 1.8);
    if (value !== null) sanitized.scale = value;
  }
  if (hasOwn(settings, "maxLines")) {
    const value = clampNumber(settings.maxLines, 1, 15);
    if (value !== null) sanitized.maxLines = Math.trunc(value);
  }
  if (hasOwn(settings, "translatedFontSize")) {
    const value = clampNumber(settings.translatedFontSize, 0.5, 2);
    if (value !== null) sanitized.translatedFontSize = value;
  }
  if (hasOwn(settings, "originalFontSize")) {
    const value = clampNumber(settings.originalFontSize, 0.5, 2);
    if (value !== null) sanitized.originalFontSize = value;
  }

  const textAlign = enumValue(settings.textAlign, ["left", "center", "right"]);
  if (hasOwn(settings, "textAlign") && textAlign) sanitized.textAlign = textAlign;

  const bgColor = enumValue(settings.bgColor, ["dark", "light"]);
  if (hasOwn(settings, "bgColor") && bgColor) sanitized.bgColor = bgColor;

  const finalContent = enumValue(settings.finalContent, ["off", "translated", "original", "both"]);
  if (hasOwn(settings, "finalContent") && finalContent) sanitized.finalContent = finalContent;

  const partialContent = enumValue(settings.partialContent, ["off", "translated", "original", "both"]);
  if (hasOwn(settings, "partialContent") && partialContent) sanitized.partialContent = partialContent;

  const fontFamily = enumValue(settings.fontFamily, [
    "system-ui, sans-serif",
    "Georgia, serif",
    "'Courier New', monospace",
    "Arial, sans-serif",
    "'Times New Roman', serif",
  ]);
  if (hasOwn(settings, "fontFamily") && fontFamily) sanitized.fontFamily = fontFamily;

  if (hasOwn(settings, "translatedColor")) {
    const value = colorValue(settings.translatedColor);
    if (value !== undefined) sanitized.translatedColor = value;
  }
  if (hasOwn(settings, "originalColor")) {
    const value = colorValue(settings.originalColor);
    if (value !== undefined) sanitized.originalColor = value;
  }

  return sanitized;
}

export function sanitizeSettingsPatch(settings) {
  if (!isPlainObject(settings)) return {};
  const sanitized = {};

  for (const key of SETTINGS_KEYS) {
    if (!hasOwn(settings, key)) continue;
    const value = settings[key];

    switch (key) {
      case "audioSource":
        sanitized[key] = enumValue(value, ["mic", "system", "both"]);
        break;
      case "transcriptionEngine":
        sanitized[key] = enumValue(value, ["openai-realtime-translate", "openai-realtime-whisper", "soniox", "local-whisper"]);
        break;
      case "localTranslationEngine":
        sanitized[key] = enumValue(value, ["none", "ollama", "libretranslate"]);
        break;
      case "enableDiarization":
        if (typeof value === "boolean") sanitized[key] = value;
        break;
      case "micDeviceIndex":
      case "systemDeviceIndex": {
        const parsed = integerOrNull(value);
        if (parsed !== undefined) sanitized[key] = parsed;
        break;
      }
      case "port": {
        const parsed = integerOrNull(value);
        if (parsed !== undefined && parsed >= 1 && parsed <= 65535) sanitized[key] = parsed;
        break;
      }
      case "meetingAudioSampleRate": {
        const parsed = integerOrNull(value);
        if (parsed !== undefined && parsed >= 8000 && parsed <= 48000) sanitized[key] = parsed;
        break;
      }
      case "meetingAudioChunkMs": {
        const parsed = integerOrNull(value);
        if (parsed !== undefined && parsed >= 20 && parsed <= 1000) sanitized[key] = parsed;
        break;
      }
      case "languageHints":
        if (Array.isArray(value)) sanitized[key] = value.filter((v) => typeof v === "string").slice(0, 20);
        break;
      case "defaultCustomContext":
        sanitized[key] = stringValue(value, 4000);
        break;
      default:
        sanitized[key] = stringValue(value);
    }

    if (sanitized[key] === undefined) delete sanitized[key];
  }

  if (hasOwn(settings, "overlay")) {
    const overlay = sanitizeOverlaySettings(settings.overlay);
    if (Object.keys(overlay).length > 0) sanitized.overlay = overlay;
  }

  return sanitized;
}

function loadSettingsFile() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const data = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf-8"));
      const sanitized = sanitizeSettingsPatch(data);
      return { ...DEFAULTS, ...sanitized, overlay: { ...DEFAULTS.overlay, ...(sanitized.overlay || {}) } };
    }
  } catch {
    // Corrupt file — fall back to defaults
  }
  return { ...DEFAULTS };
}

export function loadSettings() {
  return applyEnvOverrides(loadSettingsFile());
}

export function saveSettings(settings) {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
  const existing = loadSettingsFile();
  const patch = sanitizeSettingsPatch(settings);
  const merged = { ...existing, ...patch };
  if (patch.overlay) {
    merged.overlay = { ...existing.overlay, ...patch.overlay };
  }
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(merged, null, 2));
  return applyEnvOverrides(merged);
}
