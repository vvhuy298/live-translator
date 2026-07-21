import "dotenv/config";
import express from "express";
import compression from "compression";
import { createServer } from "http";
import { Server } from "socket.io";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import path from "path";
import { existsSync } from "fs";

import apiRoutes from "./routes/api.js";
import { loadSettings } from "./storage/settings.js";
import { createLogger } from "./logger.js";

const log = createLogger("server");

// Set FFMPEG_PATH from ffmpeg-static when not already set (Electron sets it in main.js)
if (!process.env.FFMPEG_PATH) {
  try {
    const require = createRequire(import.meta.url);
    process.env.FFMPEG_PATH = require("ffmpeg-static");
  } catch {
    // ffmpeg-static not installed — fall back to system ffmpeg
  }
}

// Add ffmpeg directory to PATH so subprocesses (Python whisper etc.) can find it
if (process.env.FFMPEG_PATH) {
  const ffmpegDir = path.dirname(process.env.FFMPEG_PATH);
  process.env.PATH = `${ffmpegDir}${path.delimiter}${process.env.PATH}`;
}

// Set AUDIOCAP_PATH for web dev mode (Electron sets it in main.js)
if (!process.env.AUDIOCAP_PATH) {
  const base = path.dirname(fileURLToPath(import.meta.url));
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

// Lazy-loaded modules — cache the Promise itself so concurrent callers share one load
let _historyP, _sonioxP, _captureP, _whisperP, _diarizeP, _devicesP, _openaiRealtimeP, _openaiWhisperP;

function getHistory() {
  if (!_historyP) _historyP = import("./storage/history.js");
  return _historyP;
}
function getSonioxSession() {
  if (!_sonioxP) _sonioxP = import("./soniox/session.js").then((m) => m.createSession);
  return _sonioxP;
}
function getCapture() {
  if (!_captureP) _captureP = import("./audio/capture.js");
  return _captureP;
}
function getWhisperSession() {
  if (!_whisperP) _whisperP = import("./local/whisper-session.js").then((m) => m.createSession);
  return _whisperP;
}
function getDiarizeSession() {
  if (!_diarizeP) _diarizeP = import("./local/diarize-session.js").then((m) => m.createSession);
  return _diarizeP;
}
function getOpenAIRealtimeSession() {
  if (!_openaiRealtimeP) _openaiRealtimeP = import("./openai/realtime-translate-session.js").then((m) => m.createSession);
  return _openaiRealtimeP;
}
function getOpenAIWhisperSession() {
  if (!_openaiWhisperP) _openaiWhisperP = import("./openai/realtime-whisper-session.js").then((m) => m.createSession);
  return _openaiWhisperP;
}
function getDevices() {
  if (!_devicesP) _devicesP = import("./audio/devices.js");
  return _devicesP;
}

function envInt(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function envString(name, fallback) {
  return process.env[name] || fallback;
}

function configuredSourceLanguage(settings) {
  if (settings.meetingSourceLanguage) return settings.meetingSourceLanguage;
  if (settings.systemWhisperLanguage && settings.systemWhisperLanguage !== "auto") return settings.systemWhisperLanguage;
  return envString("MEETING_SOURCE_LANGUAGE", "ja");
}

function configuredTargetLanguage(settings) {
  return settings.meetingTargetLanguage
    || settings.systemTargetLanguage
    || settings.targetLanguage
    || envString("MEETING_TARGET_LANGUAGE", "vi");
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const server = createServer(app);
function isAllowedLocalOrigin(origin) {
  if (!origin) return true;
  try {
    const { hostname } = new URL(origin);
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
  } catch {
    return false;
  }
}

const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      callback(null, isAllowedLocalOrigin(origin));
    },
    methods: ["GET", "POST"],
  },
  allowRequest: (req, callback) => {
    callback(null, isAllowedLocalOrigin(req.headers.origin));
  },
});

app.use(compression());
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (isAllowedLocalOrigin(origin)) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.set("Access-Control-Allow-Headers", "Content-Type");
    res.set("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});
app.use(express.json());
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("X-Frame-Options", "SAMEORIGIN");
  next();
});
app.use(express.static(path.join(__dirname, "../dist"), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith(".html")) {
      res.set("Cache-Control", "no-store");
    }
  },
}));
app.use("/api", apiRoutes);

if (process.env.ENABLE_TEST_ENDPOINTS === "true") {
  app.post("/_test/emit", (req, res) => {
    const { event, data } = req.body || {};
    if (!event) return res.status(400).json({ error: "missing event" });
    io.emit(event, data);
    res.json({ ok: true });
  });
}

// Active sessions per socket
const activeSessions = new Map();
const SESSION_TTL = 4 * 60 * 60 * 1000; // 4 hours max session

// Periodic cleanup of stale sessions (safety net for dropped connections)
const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [socketId, state] of activeSessions) {
    if (state.startedAt && now - state.startedAt > SESSION_TTL) {
      log.warn("Cleaning up stale session", { socketId, sessionId: state.dbSessionId });
      stopSession(socketId).catch(() => {});
    }
  }
}, 60_000);

// Log and emit an error event to the client in one call
function emitError(socket, payload) {
  log.warn(`Emit error: ${payload.key}`, { socketId: socket.id, ...payload.params && { params: payload.params } });
  socket.emit("error", payload);
}

io.on("connection", (socket) => {
  log.info("Client connected", { socketId: socket.id });

  socket.on("start-listening", async (opts) => {
    // Fire-and-forget cleanup of any existing session (captures are stopped synchronously)
    stopSession(socket.id).catch(() => {});

    try {
      const [history, captureModule, devicesModule] = await Promise.all([
        getHistory(), getCapture(), getDevices(),
      ]);
      const { startCapture, startSystemCapture } = captureModule;
      const { listInputDevices, checkAudiocap } = devicesModule;

      const settings = loadSettings();
      const engine = settings.transcriptionEngine || "openai-realtime-translate";
      const isOpenAIRealtime = engine === "openai-realtime-translate";
      const isOpenAIWhisper = engine === "openai-realtime-whisper";
      const isOpenAI = isOpenAIRealtime || isOpenAIWhisper;

      if (engine === "soniox" && !settings.sonioxApiKey) {
        emitError(socket, { key: "errNoApiKey" });
        return;
      }
      if (isOpenAI && !(settings.openaiApiKey || process.env.OPENAI_API_KEY)) {
        emitError(socket, { key: "errNoOpenAIApiKey" });
        return;
      }


      const resumeSessionId = opts?.sessionId;
      const requestedContext = !isOpenAIRealtime && typeof opts?.context === "string" && opts.context.trim()
        ? opts.context.trim()
        : null;
      let audioSource, micTargetLanguage, systemTargetLanguage, sessionContext;

      if (resumeSessionId) {
        // Resume existing session and re-use prior context unless overridden
        const existing = history.getSession(resumeSessionId);
        if (!existing || !existing.ended_at) {
          emitError(socket, { key: "errSessionNotFound" });
          return;
        }
        history.reopenSession(resumeSessionId);
        audioSource = existing.audio_source;
        const targetLang = existing.target_language;
        if (targetLang.includes(",")) {
          const [mic, sys] = targetLang.split(",");
          micTargetLanguage = mic;
          systemTargetLanguage = sys;
        } else {
          micTargetLanguage = targetLang;
          systemTargetLanguage = targetLang;
        }
        sessionContext = requestedContext || existing.context || null;
        if (requestedContext && requestedContext !== existing.context) {
          history.updateSessionContext(resumeSessionId, requestedContext);
        }
      } else {
        audioSource = isOpenAI ? "system" : settings.audioSource;
        const targetLanguage = isOpenAI ? configuredTargetLanguage(settings) : settings.targetLanguage;
        micTargetLanguage = settings.micTargetLanguage ?? targetLanguage;
        systemTargetLanguage = isOpenAI ? targetLanguage : (settings.systemTargetLanguage ?? targetLanguage);
        sessionContext = requestedContext || null;
      }

      const openaiSourceLanguage = configuredSourceLanguage(settings);
      const languageHints = isOpenAI ? [openaiSourceLanguage] : (settings.languageHints || ["en"]);

      const sttMode = engine === "local-whisper"
        ? (settings.enableDiarization && settings.hfToken ? "diarize" : "whisper")
        : isOpenAIRealtime ? "openai-realtime-translate"
        : isOpenAIWhisper ? "openai-realtime-whisper"
        : "soniox";

      // Pre-fetch STT module (resolves while doing device/DB work below)
      const sttFactoryP = sttMode === "diarize" ? getDiarizeSession()
        : sttMode === "whisper" ? getWhisperSession()
        : sttMode === "openai-realtime-translate" ? getOpenAIRealtimeSession()
        : sttMode === "openai-realtime-whisper" ? getOpenAIWhisperSession()
        : getSonioxSession();

      // Resolve devices
      const devices = await listInputDevices();
      const isWin = process.platform === "win32";
      const isLinux = process.platform === "linux";
      const micIndex = settings.micDeviceIndex ?? 0;
      const micDevice = devices.find((d) => d.index === micIndex);

      // On Windows/Linux, capture needs device name; on macOS, avfoundation uses index
      const micCaptureDev = (isWin || isLinux) ? micDevice?.name : micIndex;

      // System audio: native capture via audiocap (ScreenCaptureKit on macOS, WASAPI on Windows)
      // On Linux, audiocap is not available — fall back to ffmpeg + PulseAudio monitor source
      const audiocapAvailable = !isLinux && await checkAudiocap();
      const useAudiocap = audiocapAvailable && (audioSource === "system" || audioSource === "both");
      let startupBlocked = false;

      // Linux fallback: auto-detect PulseAudio monitor loopback device
      let systemCaptureDev = null;
      if (isLinux && (audioSource === "system" || audioSource === "both")) {
        const systemIndex = settings.systemDeviceIndex;
        if (systemIndex != null) {
          const systemDevice = devices.find((d) => d.index === systemIndex);
          if (systemDevice) {
            systemCaptureDev = systemDevice.name;
          } else {
            emitError(socket, { key: "errSystemDeviceNotFound", params: { index: systemIndex } });
            startupBlocked = true;
          }
        } else {
          // Auto-detect PulseAudio monitor source
          const loopback = devices.find((d) => /\.monitor$/i.test(d.name));
          if (loopback) {
            systemCaptureDev = loopback.name;
          } else {
            emitError(socket, { key: "errNoLoopbackLinux" });
            startupBlocked = true;
          }
        }
      }

      if ((audioSource === "system" || audioSource === "both") && !useAudiocap && !isLinux) {
        emitError(socket, { key: "errAudiocapNotFound" });
        startupBlocked = true;
      }

      if (startupBlocked) {
        socket.emit("status", { listening: false });
        return;
      }

      const deviceName = micDevice?.name || `Device ${micIndex}`;

      // Create or reuse history session
      let dbSessionId;
      if (resumeSessionId) {
        dbSessionId = resumeSessionId;
      } else {
        const historyTargetLang = audioSource === "both" && micTargetLanguage !== systemTargetLanguage
          ? `${micTargetLanguage},${systemTargetLanguage}`
          : (audioSource === "system" ? systemTargetLanguage : micTargetLanguage);
        dbSessionId = history.createSession(audioSource, historyTargetLang, deviceName, sessionContext);
      }

      log.info("Session starting", {
        socketId: socket.id,
        sessionId: dbSessionId,
        engine: sttMode,
        source: audioSource,
        micLang: micTargetLanguage,
        systemLang: systemTargetLanguage,
        resume: !!resumeSessionId,
      });

      const state = {
        dbSessionId,
        audioSource,
        paused: false,
        stopping: false,
        captures: [],
        sttSessions: [],
        partialTimers: [],
        startedAt: Date.now(),
      };

      const sources = audioSource === "both"
        ? ["mic", "system"]
        : [audioSource];

      // Register state and ACK the client immediately — STT setup continues below
      activeSessions.set(socket.id, state);
      socket.emit("status", { listening: true, sessionId: dbSessionId, audioSource });

      const createSTT = await sttFactoryP;

      await Promise.all(sources.map(async (source) => {
        const isSystemSource = source === "system";
        const useNativeCapture = isSystemSource && useAudiocap;
        const captureOptions = isOpenAI
          ? {
              sampleRate: Number(settings.meetingAudioSampleRate) || envInt("MEETING_AUDIO_SAMPLE_RATE", 24000),
              chunkMs: Number(settings.meetingAudioChunkMs) || envInt("MEETING_AUDIO_CHUNK_MS", 40),
            }
          : {};
        // On Linux, system source uses ffmpeg+pulse with monitor device
        const captureDev = isSystemSource
          ? (isLinux ? systemCaptureDev : null)
          : micCaptureDev;

        if (!useNativeCapture && captureDev == null) {
          emitError(socket, { key: "errNoDevice", params: { source } });
          return;
        }

        // Start audio capture with retry on crash
        let retryCount = 0;
        const MAX_RETRIES = 3;
        let currentCapture = null;

        function launchCapture() {
          const capture = useNativeCapture
            ? startSystemCapture(captureOptions)
            : startCapture(captureDev, captureOptions);
          currentCapture = capture;
          capture.onError((err) => {
            // Screen Recording permission denied — no retry, show specific error
            if (err.message === "SCREEN_RECORDING_PERMISSION_DENIED") {
              emitError(socket, { key: "errScreenRecordingPermission" });
              socket.emit("status", { listening: false });
              stopSession(socket.id).catch((stopErr) => log.error("Stop after capture permission error failed", stopErr));
              return;
            }
            emitError(socket, { key: "errAudioCapture", params: { source, detail: err.message } });
            // Retry if session is still active
            if (retryCount < MAX_RETRIES && activeSessions.get(socket.id) === state && !state.paused) {
              retryCount++;
              log.warn(`Capture crashed, retrying (${retryCount}/${MAX_RETRIES})`, { device: captureDev, source });
              setTimeout(() => {
                if (activeSessions.get(socket.id) === state) {
                  const nextCapture = launchCapture();
                  // Re-pipe to STT
                  nextCapture.stream.on("data", (chunk) => {
                    if (activeSessions.get(socket.id) === state && !state.paused) stt.sendAudio(chunk);
                  });
                  state.captures = state.captures.filter((c) => c !== capture);
                  state.captures.push(nextCapture);
                }
              }, 1000 * retryCount);
              return;
            }
            socket.emit("status", { listening: false });
            stopSession(socket.id).catch((stopErr) => log.error("Stop after capture error failed", stopErr));
          });
          return capture;
        }

        const capture = launchCapture();
        state.captures.push(capture);

        // Create STT session
        const sourceTargetLang = source === "mic" ? micTargetLanguage : systemTargetLanguage;
        let stt;
        if (engine === "local-whisper") {
          const sessionOpts = {
            targetLanguage: sourceTargetLang,
            languageHints,
            whisperModel: settings.whisperModel || "base",
            whisperLanguage: source === "mic"
              ? (settings.micWhisperLanguage || "auto")
              : (settings.systemWhisperLanguage || "auto"),
            localTranslationEngine: settings.localTranslationEngine || "none",
            ollamaBaseUrl: settings.ollamaBaseUrl,
            ollamaModel: settings.ollamaModel,
            libreTranslateUrl: settings.libreTranslateUrl,
            context: sessionContext,
          };
          stt = sttMode === "diarize"
            ? createSTT({ ...sessionOpts, hfToken: settings.hfToken })
            : createSTT(sessionOpts);
        } else if (isOpenAIRealtime) {
          stt = createSTT({
            apiKey: settings.openaiApiKey || process.env.OPENAI_API_KEY,
            model: settings.openaiRealtimeModel || envString("OPENAI_REALTIME_TRANSLATE_MODEL", "gpt-realtime-translate"),
            transcriptionModel: settings.openaiWhisperModel
              || envString("OPENAI_REALTIME_TRANSCRIPTION_MODEL", envString("OPENAI_REALTIME_WHISPER_MODEL", "gpt-realtime-whisper")),
            sourceLanguage: openaiSourceLanguage,
            targetLanguage: systemTargetLanguage,
            sampleRate: captureOptions.sampleRate,
            chunkMs: captureOptions.chunkMs,
            context: sessionContext,
          });
        } else if (isOpenAIWhisper) {
          stt = createSTT({
            apiKey: settings.openaiApiKey || process.env.OPENAI_API_KEY,
            model: settings.openaiWhisperModel
              || envString("OPENAI_REALTIME_TRANSCRIPTION_MODEL", envString("OPENAI_REALTIME_WHISPER_MODEL", "gpt-realtime-whisper")),
            sourceLanguage: openaiSourceLanguage,
            targetLanguage: sourceTargetLang,
            sampleRate: captureOptions.sampleRate,
            chunkMs: captureOptions.chunkMs,
            ollamaBaseUrl: settings.ollamaBaseUrl,
            ollamaModel: settings.ollamaModel,
            context: sessionContext,
          });
        } else {
          stt = createSTT({ targetLanguage: sourceTargetLang, languageHints, apiKey: settings.sonioxApiKey || undefined, context: sessionContext });
        }

        // In "both" mode, prefix speaker IDs with source to avoid collisions
        // between independent STT sessions (e.g. spk_0 from mic vs spk_0 from system)
        const prefixSpeaker = (obj) => {
          if (audioSource !== "both" || !obj.speaker) return obj;
          return { ...obj, speaker: `${source}:${obj.speaker}` };
        };
        const acceptsOutput = () => (activeSessions.get(socket.id) === state || state.stopping) && !state.paused;

        // Batch partial results — flush at most every 100ms to reduce message overhead
        let pendingPartial = null;
        let partialTimer = null;
        stt.onPartial((partial) => {
          if (!acceptsOutput()) return;
          pendingPartial = { source, ...prefixSpeaker(partial) };
          if (!partialTimer) {
            partialTimer = setTimeout(() => {
              if (pendingPartial && acceptsOutput()) socket.emit("partial-result", pendingPartial);
              pendingPartial = null;
              partialTimer = null;
            }, 100);
          }
        });
        state.partialTimers.push(() => {
          clearTimeout(partialTimer);
          pendingPartial = null;
          partialTimer = null;
        });

        let pendingOriginal = null;
        let originalTimer = null;
        stt.onOriginal?.((original) => {
          if (!acceptsOutput()) return;
          const line = {
            source,
            ...prefixSpeaker(original),
            timestamp: original.timestamp || new Date().toISOString(),
          };
          if (line.final) {
            clearTimeout(originalTimer);
            pendingOriginal = null;
            originalTimer = null;
            socket.emit("transcript-line", line);
            return;
          }
          pendingOriginal = line;
          if (!originalTimer) {
            originalTimer = setTimeout(() => {
              if (pendingOriginal && acceptsOutput()) socket.emit("transcript-line", pendingOriginal);
              pendingOriginal = null;
              originalTimer = null;
            }, 100);
          }
        });
        state.partialTimers.push(() => {
          clearTimeout(originalTimer);
          pendingOriginal = null;
          originalTimer = null;
        });

        stt.onUtterance((utterance) => {
          if (!acceptsOutput()) return;
          const prefixed = prefixSpeaker(utterance);
          socket.emit("utterance", { source, ...prefixed });
          if (utterance.originalText || utterance.translatedText) {
            history.addUtterance(dbSessionId, { ...prefixed, originalText: prefixed.originalText || "", source });
          }
        });

        stt.onError((err) => {
          const key = engine === "local-whisper" ? "errWhisper" : isOpenAI ? "errOpenAI" : "errSoniox";
          emitError(socket, { key, params: { detail: err.message } });
        });
        if (typeof stt.onStatus === "function") {
          stt.onStatus((status) => {
            if (activeSessions.get(socket.id) !== state || state.paused) return;
            socket.emit("status", {
              listening: true,
              sessionId: dbSessionId,
              audioSource,
              statusKey: status.statusKey,
              statusClass: status.statusClass,
            });
          });
        }

        await stt.connect();

        // Abort if session was stopped or replaced while connecting
        if (activeSessions.get(socket.id) !== state) {
          capture.stop();
          stt.stop().catch(() => {});
          return;
        }

        await stt.startStreaming();

        capture.stream.on("data", (chunk) => {
          if (activeSessions.get(socket.id) === state && !state.paused) stt.sendAudio(chunk);
        });
        capture.stream.on("end", () => stt.stop().catch(() => {}));

        if (!state.captures.includes(capture)) state.captures.push(capture);
        state.sttSessions.push(stt);
      }));

      log.info("All sources connected", { socketId: socket.id, sessionId: dbSessionId });
    } catch (err) {
      // Revert to stopped state on failure
      stopSession(socket.id).catch(() => {});
      socket.emit("status", { listening: false });
      const key = err.message?.includes("authenticate") || err.message?.includes("401") || err.message?.includes("Unauthorized")
        ? (["openai-realtime-translate", "openai-realtime-whisper"].includes(loadSettings().transcriptionEngine) ? "errOpenAIAuth" : "errInvalidApiKey")
        : err.message?.includes("ENOTFOUND") || err.message?.includes("ECONNREFUSED")
        ? "errNetwork"
        : "errStartFailed";
      emitError(socket, { key, params: { detail: err.message } });
      log.error("Start error", err);
    }
  });

  socket.on("pause-listening", () => {
    const state = activeSessions.get(socket.id);
    if (!state || state.paused) return;

    state.paused = true;
    for (const clearTimer of state.partialTimers || []) clearTimer();
    for (const capture of state.captures) {
      capture.pause();
    }
    for (const stt of state.sttSessions) {
      stt.pause?.();
    }
    socket.emit("status", { listening: true, paused: true, sessionId: state.dbSessionId, audioSource: state.audioSource });
    log.info("Paused", { socketId: socket.id });
  });

  socket.on("resume-listening", () => {
    const state = activeSessions.get(socket.id);
    if (!state || !state.paused) return;

    for (const capture of state.captures) {
      capture.resume();
    }
    for (const stt of state.sttSessions) {
      stt.resume?.();
    }
    state.paused = false;
    socket.emit("status", { listening: true, paused: false, sessionId: state.dbSessionId, audioSource: state.audioSource });
    log.info("Resumed", { socketId: socket.id });
  });

  socket.on("stop-listening", async () => {
    try {
      const ended = await stopSession(socket.id);
      if (ended) {
        socket.emit("session-ended", ended);
      } else {
        socket.emit("status", { listening: false });
      }
    } catch (err) {
      socket.emit("status", { listening: false });
      log.error("Stop error", err);
    }
  });

  socket.on("disconnect", async () => {
    await stopSession(socket.id);
    log.info("Client disconnected", { socketId: socket.id });
  });
});

async function stopSession(socketId) {
  const state = activeSessions.get(socketId);
  if (!state) return null;

  // Remove immediately to prevent double-stop from concurrent disconnect + stop-listening
  state.stopping = true;
  activeSessions.delete(socketId);

  log.info("Stopping session", { socketId, sessionId: state.dbSessionId });

  // Clear batched partial timers
  for (const clearTimer of state.partialTimers || []) clearTimer();

  for (const capture of state.captures) {
    capture.stop();
  }

  const history = await getHistory();
  await Promise.all(state.sttSessions.map((stt) => stt.stop().catch(() => {})));
  state.stopping = false;
  history.endSession(state.dbSessionId);
  const sessionData = history.getSession(state.dbSessionId);
  const utterances = history.getUtterances(state.dbSessionId);
  const speakerAliases = Object.fromEntries(
    history.getSpeakerAliases(state.dbSessionId).map((row) => [row.speaker, row.alias]),
  );
  return {
    sessionId: state.dbSessionId,
    sessionData: { ...sessionData, utterances, speakerAliases },
    utterances,
  };
}

// Start server
export async function startServer(overridePort) {
  const settings = loadSettings();
  const PORT = Number(overridePort) || Number(process.env.PORT) || Number(settings.port) || 3333;
  const HOST = process.env.HOST || "127.0.0.1";
  return new Promise((resolve, reject) => {
    const onListening = () => {
      server.off("error", onError);
      log.info(`Server running at http://localhost:${PORT}`);
      resolve(PORT);
    };
    const onError = (err) => {
      server.off("listening", onListening);
      reject(err);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(PORT, HOST);
  });
}

export function stopServer() {
  clearInterval(cleanupInterval);
  const stops = [...activeSessions.keys()].map((id) => stopSession(id).catch(() => {}));
  return Promise.all(stops).then(() => new Promise((resolve) => {
    server.close(() => resolve());
  }));
}

// Graceful shutdown — clean up all active sessions and timers
async function shutdown() {
  clearInterval(cleanupInterval);
  const stops = [...activeSessions.keys()].map((id) => stopSession(id).catch(() => {}));
  await Promise.all(stops);
  server.close();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

// Auto-start when running directly (not via Electron)
if (!process.env.ELECTRON) {
  startServer().catch((err) => {
    log.error(`Server failed to start: ${err.code || err.message}`, {
      code: err.code,
      address: err.address,
      port: err.port,
    });
    process.exit(1);
  });
}
