import WebSocket from "ws";
import { createLogger } from "../logger.js";
import { translateText } from "../local/translate.js";

const log = createLogger("openai-whisper");

const DEFAULT_MODEL = "gpt-realtime-whisper";
const DEFAULT_SAMPLE_RATE = 24000;
const DEFAULT_CHUNK_MS = 40;
const DEFAULT_SOURCE_LANGUAGE = "ja";
const DEFAULT_TARGET_LANGUAGE = "vi";
const MAX_WS_BUFFER_BYTES = 512 * 1024;
const MAX_QUEUE_MS = 2000;
const HEARTBEAT_MS = 15000;
const STALE_CONNECTION_MS = 45000;

function envInt(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function envString(name, fallback) {
  return process.env[name] || fallback;
}

function sanitizeEvent(event) {
  const copy = { ...event };
  if (copy.audio) copy.audio = `[base64:${copy.audio.length}]`;
  if (copy.delta && typeof copy.delta === "string" && copy.delta.length > 160) {
    copy.delta = `${copy.delta.slice(0, 160)}...`;
  }
  return copy;
}

function isAuthOrQuotaError(message = "") {
  return /401|403|authenticate|auth|invalid api key|quota|insufficient|rate limit/i.test(message);
}

function rms(buffer) {
  if (!buffer?.length) return 0;
  let sum = 0;
  const samples = Math.floor(buffer.length / 2);
  if (!samples) return 0;
  for (let i = 0; i + 1 < buffer.length; i += 2) {
    const sample = buffer.readInt16LE(i) / 32768;
    sum += sample * sample;
  }
  return Math.sqrt(sum / samples);
}

export function createSession(options = {}) {
  const callbacks = {
    partial: [],
    utterance: [],
    error: [],
    status: [],
  };

  const config = {
    apiKey: options.apiKey || process.env.OPENAI_API_KEY,
    model: options.model || envString("OPENAI_REALTIME_TRANSCRIPTION_MODEL", envString("OPENAI_REALTIME_WHISPER_MODEL", DEFAULT_MODEL)),
    sourceLanguage: options.sourceLanguage || envString("MEETING_SOURCE_LANGUAGE", DEFAULT_SOURCE_LANGUAGE),
    targetLanguage: options.targetLanguage || envString("MEETING_TARGET_LANGUAGE", DEFAULT_TARGET_LANGUAGE),
    sampleRate: Number(options.sampleRate) || envInt("MEETING_AUDIO_SAMPLE_RATE", DEFAULT_SAMPLE_RATE),
    chunkMs: Number(options.chunkMs) || envInt("MEETING_AUDIO_CHUNK_MS", DEFAULT_CHUNK_MS),
    maxWsBufferBytes: Number(options.maxWsBufferBytes) || MAX_WS_BUFFER_BYTES,
    ollamaBaseUrl: options.ollamaBaseUrl || envString("OLLAMA_BASE_URL", "http://localhost:11434"),
    ollamaModel: options.ollamaModel || envString("OLLAMA_MODEL", "llama3.2"),
    context: options.context || null,
  };

  const translationSettings = {
    localTranslationEngine: "ollama",
    ollamaBaseUrl: config.ollamaBaseUrl,
    ollamaModel: config.ollamaModel,
    targetLanguage: config.targetLanguage,
    context: config.context,
  };

  const createSocket = options.createSocket || ((url, wsOptions) => new WebSocket(url, wsOptions));

  let ws = null;
  let stopped = false;
  let connected = false;
  let fatal = false;
  let reconnectAttempt = 0;
  let reconnectTimer = null;
  let paused = false;
  let heartbeatTimer = null;
  let lastServerEventAt = 0;
  let lastAudioSentAt = 0;
  let silentMs = 0;
  let rawEventsLogged = 0;
  let currentOriginal = "";
  let droppedChunks = 0;
  const queue = [];
  let queuedBytes = 0;
  const chunkBytes = Math.max(2, Math.round(config.sampleRate * 2 * config.chunkMs / 1000));
  const maxQueueBytes = Math.round(config.sampleRate * 2 * MAX_QUEUE_MS / 1000);

  function emit(kind, payload) {
    for (const cb of callbacks[kind]) {
      try { cb(payload); } catch (err) { log.warn("Callback failed", { kind, error: err.message }); }
    }
  }

  function emitStatus(statusKey, statusClass = "listening", params = {}) {
    emit("status", { statusKey, statusClass, ...params });
  }

  function resetCurrent() {
    currentOriginal = "";
  }

  function appendDelta(original) {
    currentOriginal += original;
    emitStatus("translating");
    emit("partial", {
      originalText: currentOriginal,
      translatedText: "",
      speaker: null,
    });
  }

  async function finalizeUtterance(transcript) {
    const original = transcript.trim();
    if (!original) return;

    let translatedText = "";
    try {
      const result = await translateText(original, config.sourceLanguage, translationSettings);
      translatedText = result.translated || "";
    } catch (err) {
      log.warn("Ollama translation failed", { error: err.message });
    }

    emit("utterance", {
      originalText: original,
      originalLanguage: config.sourceLanguage,
      translatedText,
      translationLanguage: config.targetLanguage,
      timestamp: new Date().toISOString(),
      metrics: {
        audioChunkMs: config.chunkMs,
        queueMs: Math.round(queuedBytes / (config.sampleRate * 2) * 1000),
        firstDeltaLatencyMs: lastAudioSentAt ? Date.now() - lastAudioSentAt : null,
        wsBufferedAmount: ws?.bufferedAmount || 0,
        droppedChunks,
      },
    });
  }

  function handleEvent(event) {
    if (stopped) return;
    lastServerEventAt = Date.now();
    if (rawEventsLogged < 30) {
      rawEventsLogged++;
      log.info("OpenAI whisper event", sanitizeEvent(event));
    } else {
      log.debug("OpenAI whisper event type", { type: event.type });
    }

    switch (event.type) {
      case "session.created":
      case "session.updated":
        emitStatus("listening");
        return;

      case "conversation.item.input_audio_transcription.delta":
        if (event.delta) appendDelta(event.delta);
        return;

      case "conversation.item.input_audio_transcription.completed":
        // Use the confirmed final transcript from the completed event, but reset the buffer
        // synchronously before the async translation so any new delta accumulates into the next
        // utterance instead of being lost or merged into the finalizing one.
        {
          const transcript = event.transcript || currentOriginal;
          resetCurrent();
          finalizeUtterance(transcript).catch((err) => {
            log.warn("finalizeUtterance error", { error: err.message });
          });
        }
        return;

      case "error": {
        const message = event.error?.message || event.message || "OpenAI Whisper error";
        if (isAuthOrQuotaError(message)) fatal = true;
        emit("error", new Error(message));
        return;
      }

      default:
        return;
    }
  }

  function sendSessionUpdate() {
    ws.send(JSON.stringify({
      type: "session.update",
      session: {
        type: "transcription",
        audio: {
          input: {
            format: { type: "audio/pcm", rate: config.sampleRate },
            transcription: { model: config.model, language: config.sourceLanguage },
            turn_detection: {
              type: "server_vad",
              threshold: 0.5,
              prefix_padding_ms: 300,
              silence_duration_ms: 500,
            },
          },
        },
      },
    }));
  }

  function flushQueue() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    while (queue.length > 0) {
      if (ws.bufferedAmount > config.maxWsBufferBytes) {
        droppedChunks++;
        emitStatus("networkSlowDroppingAudio", "listening");
        break;
      }
      const chunk = queue.shift();
      queuedBytes -= chunk.length;
      // NOTE: no "session." prefix for transcription API (differs from realtime-translate)
      ws.send(JSON.stringify({
        type: "input_audio_buffer.append",
        audio: chunk.toString("base64"),
      }));
      lastAudioSentAt = Date.now();
    }
  }

  function enqueueChunk(chunk) {
    queue.push(chunk);
    queuedBytes += chunk.length;
    while (queuedBytes > maxQueueBytes && queue.length > 0) {
      const dropped = queue.shift();
      queuedBytes -= dropped.length;
      droppedChunks++;
    }
    flushQueue();
  }

  function clearTimers() {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    reconnectTimer = null;
    heartbeatTimer = null;
  }

  function startHeartbeat() {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(() => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      try { ws.ping(); } catch {}
      if (Date.now() - lastServerEventAt > STALE_CONNECTION_MS) {
        emitStatus("reconnectingOpenAI", "paused");
        try { ws.terminate(); } catch {}
      }
    }, HEARTBEAT_MS);
  }

  function scheduleReconnect() {
    if (stopped || fatal || paused) return;
    connected = false;
    queuedBytes = 0;
    queue.length = 0;
    resetCurrent();
    emitStatus("reconnectingOpenAI", "paused");
    const delays = [500, 1000, 2000, 5000];
    const delay = delays[Math.min(reconnectAttempt, delays.length - 1)];
    reconnectAttempt++;
    reconnectTimer = setTimeout(() => {
      connectWebSocket().catch((err) => {
        emit("error", err);
        scheduleReconnect();
      });
    }, delay);
  }

  function connectWebSocket() {
    if (!config.apiKey) {
      return Promise.reject(new Error("OPENAI_API_KEY missing"));
    }

    emitStatus(reconnectAttempt ? "reconnectingOpenAI" : "connectingOpenAI", reconnectAttempt ? "paused" : "");
    return new Promise((resolve, reject) => {
      const url = `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(config.model)}`;
      const socket = createSocket(url, {
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
        },
      });
      ws = socket;
      let settled = false;

      socket.on("open", () => {
        connected = true;
        reconnectAttempt = 0;
        lastServerEventAt = Date.now();
        emitStatus("listening");
        sendSessionUpdate();
        startHeartbeat();
        flushQueue();
        settled = true;
        resolve();
      });

      socket.on("message", (raw) => {
        try {
          handleEvent(JSON.parse(raw.toString()));
        } catch (err) {
          log.warn("Failed to parse OpenAI whisper event", { error: err.message });
        }
      });

      socket.on("error", (err) => {
        if (!settled) {
          settled = true;
          reject(err);
          return;
        }
        emit("error", err);
      });

      socket.on("close", (code, reason) => {
        connected = false;
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = null;
        const reasonText = reason?.toString?.() || "";
        if (!stopped) {
          log.warn("OpenAI whisper websocket closed", { code, reason: reasonText });
          if (code === 1008 || isAuthOrQuotaError(reasonText)) fatal = true;
          if (!settled) {
            settled = true;
            reject(new Error(reasonText || `OpenAI websocket closed (${code})`));
          } else if (!fatal) {
            scheduleReconnect();
          }
        }
      });
    });
  }

  return {
    config,

    async connect() {
      stopped = false;
      fatal = false;
      await connectWebSocket();
    },

    async startStreaming() {
      emitStatus(connected ? "listening" : "connectingOpenAI");
    },

    sendAudio(chunk) {
      if (stopped || fatal || !Buffer.isBuffer(chunk)) return;

      const level = rms(chunk);
      const durationMs = Math.round(chunk.length / (config.sampleRate * 2) * 1000);
      silentMs = level < 0.003 ? silentMs + durationMs : 0;
      if (silentMs >= 10000) {
        emitStatus("noSystemAudioDetected", "paused");
        silentMs = 0;
      }

      for (let offset = 0; offset < chunk.length; offset += chunkBytes) {
        enqueueChunk(chunk.subarray(offset, Math.min(offset + chunkBytes, chunk.length)));
      }
    },

    async stop() {
      stopped = true;
      clearTimers();
      queuedBytes = 0;
      queue.length = 0;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        await new Promise((resolve) => {
          ws.once("close", resolve);
          try { ws.close(1000, "client stop"); } catch { resolve(); }
          setTimeout(resolve, 1000);
        });
      }
    },

    pause() {
      paused = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
    },

    resume() {
      paused = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      // TODO(P2): nếu resume() bị gọi 2 lần liên tiếp (double-fire UI, hoặc trùng lúc reconnect tự
      // nhiên), có thể double-connect y hệt bug đã vá ở realtime-translate-session.js. Mirror
      // `connecting` guard pattern từ đó nếu quan sát thấy double-connect thật ở engine này.
      if (!stopped && !fatal && !connected) {
        connectWebSocket().catch((err) => {
          emit("error", err);
          scheduleReconnect();
        });
      }
    },

    onPartial(callback) { callbacks.partial.push(callback); },
    onUtterance(callback) { callbacks.utterance.push(callback); },
    onError(callback) { callbacks.error.push(callback); },
    onStatus(callback) { callbacks.status.push(callback); },
  };
}
