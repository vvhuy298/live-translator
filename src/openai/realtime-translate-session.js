import WebSocket from "ws";
import { createLogger } from "../logger.js";

const log = createLogger("openai-realtime");

const DEFAULT_MODEL = "gpt-realtime-translate";
const DEFAULT_TRANSCRIPTION_MODEL = "gpt-realtime-whisper";
const DEFAULT_SAMPLE_RATE = 24000;
const DEFAULT_CHUNK_MS = 40;
const DEFAULT_SOURCE_LANGUAGE = "ja";
const DEFAULT_TARGET_LANGUAGE = "vi";
const MAX_WS_BUFFER_BYTES = 512 * 1024;
const MAX_QUEUE_MS = 2000;
const SOFT_FINAL_MS = 1200;
// Grace waited at a sentence boundary for the (slower) Whisper original transcript to catch up before
// flushing, so the emitted utterance keeps its Japanese line. Whisper lags the translation stream; env-tunable.
const ORIGINAL_GRACE_MS = envInt("OPENAI_TRANSLATE_ORIGINAL_GRACE_MS", 1500);
// Minimum translated length before a punctuation mark is treated as a real sentence boundary. Below this,
// short exclamations ("Ừ.", "Ửm.") keep accumulating instead of each becoming its own line. Env-tunable;
// set to 0 to cut at every punctuation mark. The soft-final idle timer is always the safety flush.
const MIN_COMMIT_CHARS = envInt("OPENAI_TRANSLATE_MIN_COMMIT_CHARS", 16);
// Vietnamese/Japanese sentence-final punctuation (optionally followed by closing quotes/brackets).
const SENTENCE_END_RE = /[。．.！？!?…]["'”’）」』]*\s*$/;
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
    model: options.model || envString("OPENAI_REALTIME_TRANSLATE_MODEL", DEFAULT_MODEL),
    transcriptionModel: options.transcriptionModel
      || envString("OPENAI_REALTIME_TRANSCRIPTION_MODEL", envString("OPENAI_REALTIME_WHISPER_MODEL", DEFAULT_TRANSCRIPTION_MODEL)),
    sourceLanguage: options.sourceLanguage || envString("MEETING_SOURCE_LANGUAGE", DEFAULT_SOURCE_LANGUAGE),
    targetLanguage: options.targetLanguage || envString("MEETING_TARGET_LANGUAGE", DEFAULT_TARGET_LANGUAGE),
    sampleRate: Number(options.sampleRate) || envInt("MEETING_AUDIO_SAMPLE_RATE", DEFAULT_SAMPLE_RATE),
    chunkMs: Number(options.chunkMs) || envInt("MEETING_AUDIO_CHUNK_MS", DEFAULT_CHUNK_MS),
    maxWsBufferBytes: Number(options.maxWsBufferBytes) || MAX_WS_BUFFER_BYTES,
  };

  const createSocket = options.createSocket || ((url, wsOptions) => new WebSocket(url, wsOptions));

  let ws = null;
  let stopped = false;
  let connected = false;
  let fatal = false;
  let reconnectAttempt = 0;
  let reconnectTimer = null;
  let heartbeatTimer = null;
  let softFinalTimer = null;
  let lastServerEventAt = 0;
  let lastAudioSentAt = 0;
  let silentMs = 0;
  let rawEventsLogged = 0;
  let currentOriginal = "";
  let currentTranslated = "";
  let pendingCommit = false; // at a sentence boundary, waiting up to ORIGINAL_GRACE_MS for the Japanese original
  let firstDeltaAt = null;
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

  function clearSoftFinal() {
    if (softFinalTimer) clearTimeout(softFinalTimer);
    softFinalTimer = null;
  }

  function resetCurrent() {
    currentOriginal = "";
    currentTranslated = "";
    pendingCommit = false;
    firstDeltaAt = null;
    clearSoftFinal();
  }

  // Reached a sentence boundary (Vietnamese punctuation or a translation .done). Commit the {original,
  // translated} pair. If Whisper's original transcript has not caught up yet, wait a short grace so the
  // utterance keeps its Japanese line; if the grace lapses, flush best-effort (clean Vietnamese, empty JA).
  function commitBoundary() {
    // Too short to be its own line yet → keep accumulating so short back-channel phrases don't each
    // become a separate utterance. The soft-final idle timer still flushes when speech actually pauses.
    if (currentTranslated.trim().length < MIN_COMMIT_CHARS) {
      scheduleSoftFinal();
      return;
    }
    if (currentOriginal.trim()) {
      flushSoftFinal();
      return;
    }
    pendingCommit = true;
    clearSoftFinal();
    softFinalTimer = setTimeout(flushSoftFinal, ORIGINAL_GRACE_MS);
  }

  function flushSoftFinal() {
    const translated = currentTranslated.trim();
    const original = currentOriginal.trim();
    if (!translated && !original) return;

    emit("utterance", {
      originalText: original,
      originalLanguage: config.sourceLanguage,
      translatedText: translated,
      translationLanguage: config.targetLanguage,
      timestamp: new Date().toISOString(),
      metrics: {
        audioChunkMs: config.chunkMs,
        queueMs: Math.round(queuedBytes / (config.sampleRate * 2) * 1000),
        firstDeltaLatencyMs: firstDeltaAt && lastAudioSentAt ? firstDeltaAt - lastAudioSentAt : null,
        finalLatencyMs: lastAudioSentAt ? Date.now() - lastAudioSentAt : null,
        wsBufferedAmount: ws?.bufferedAmount || 0,
        droppedChunks,
      },
    });
    resetCurrent();
  }

  function scheduleSoftFinal() {
    clearSoftFinal();
    softFinalTimer = setTimeout(flushSoftFinal, SOFT_FINAL_MS);
  }

  function appendDelta({ original = "", translated = "" }) {
    // A new translated delta while we are still waiting for the previous sentence's original means the
    // next sentence has begun — commit the previous one now (best-effort) before starting the new one,
    // so two sentences never merge into one utterance.
    if (pendingCommit && translated) {
      pendingCommit = false;
      flushSoftFinal();
    }
    if (original) currentOriginal += original;
    if (translated) currentTranslated += translated;
    if (!firstDeltaAt) firstDeltaAt = Date.now();
    emitStatus("translating");
    emit("partial", {
      originalText: currentOriginal,
      translatedText: currentTranslated,
      speaker: null,
    });

    // The Japanese original we were waiting for has now arrived → commit the full pair.
    if (pendingCommit && currentOriginal.trim()) {
      pendingCommit = false;
      flushSoftFinal();
      return;
    }
    // Sentence-final punctuation in the translation → sentence boundary.
    if (translated && SENTENCE_END_RE.test(currentTranslated)) {
      commitBoundary();
      return;
    }
    scheduleSoftFinal();
  }

  function finishOriginal(text) {
    const original = (text || "").trim();
    if (!original) return;
    currentOriginal = original;
    emit("partial", {
      originalText: currentOriginal,
      translatedText: currentTranslated,
      speaker: null,
    });
    // The original we were waiting for at a sentence boundary has arrived → commit the full pair.
    if (pendingCommit) {
      pendingCommit = false;
      flushSoftFinal();
      return;
    }
    scheduleSoftFinal();
  }

  function finishText(text) {
    if (text && text.trim()) currentTranslated = text;
    // A translation .done is a firm sentence boundary from the API.
    commitBoundary();
  }

  function handleEvent(event) {
    lastServerEventAt = Date.now();
    if (event.type === "session.output_audio.delta") {
      return;
    }
    if (rawEventsLogged < 30) {
      rawEventsLogged++;
      log.info("OpenAI event", sanitizeEvent(event));
    } else {
      log.debug("OpenAI event type", { type: event.type });
    }

    switch (event.type) {
      case "session.created":
      case "session.updated":
        emitStatus("listening");
        return;
      case "session.output_transcript.delta":
      case "response.output_audio_transcript.delta":
      case "response.output_text.delta":
      case "response.text.delta":
        appendDelta({ translated: event.delta || "" });
        return;
      case "session.input_transcript.delta":
      case "conversation.item.input_audio_transcription.delta":
        appendDelta({ original: event.delta || "" });
        return;
      case "session.input_transcript.completed":
      case "conversation.item.input_audio_transcription.completed":
        finishOriginal(event.transcript || event.text || currentOriginal);
        return;
      case "session.output_transcript.done":
      case "response.output_audio_transcript.done":
      case "response.output_text.done":
      case "response.text.done":
        finishText(event.transcript || event.text || currentTranslated);
        return;
      case "error": {
        const message = event.error?.message || event.message || "OpenAI Realtime error";
        if (isAuthOrQuotaError(message)) fatal = true;
        emit("error", new Error(message));
        return;
      }
      default:
        return;
    }
  }

  function sendSessionUpdate() {
    const eventType = process.env.OPENAI_REALTIME_TRANSLATE_SESSION_EVENT || "session.update";
    const session = {
      audio: {
        input: {
          transcription: {
            model: config.transcriptionModel,
          },
        },
        output: {
          language: config.targetLanguage,
        },
      },
    };
    ws.send(JSON.stringify({ type: eventType, session }));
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
      ws.send(JSON.stringify({
        type: "session.input_audio_buffer.append",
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
    clearSoftFinal();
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
    if (stopped || fatal) return;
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
      const url = `wss://api.openai.com/v1/realtime/translations?model=${encodeURIComponent(config.model)}`;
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
          log.warn("Failed to parse OpenAI event", { error: err.message });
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
          log.warn("OpenAI websocket closed", { code, reason: reasonText });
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
      flushSoftFinal();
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

    onPartial(callback) {
      callbacks.partial.push(callback);
    },

    onUtterance(callback) {
      callbacks.utterance.push(callback);
    },

    onError(callback) {
      callbacks.error.push(callback);
    },

    onStatus(callback) {
      callbacks.status.push(callback);
    },
  };
}
