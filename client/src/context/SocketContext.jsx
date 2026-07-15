import { createContext, useContext, useReducer, useEffect, useMemo } from "react";
import { io } from "socket.io-client";
import { getSpeakerIndex } from "../utils/speakerColors";

const SocketActionsContext = createContext(null);
const SessionContext = createContext(null);
const TranscriptContext = createContext(null);
const UIContext = createContext(null);

const OVERLAY_DEFAULTS = {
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
  originalFontSize: 0.95,
  originalColor: "",
};

function loadOverlaySettings() {
  try {
    const saved = localStorage.getItem("overlay-settings");
    if (saved) return { ...OVERLAY_DEFAULTS, ...JSON.parse(saved) };
  } catch {}
  return { ...OVERLAY_DEFAULTS };
}

const initialState = {
  isListening: false,
  isPaused: false,
  currentSessionId: null,
  selectedSessionId: null,
  selectedSessionData: null,
  pendingAction: false,
  statusText: "connecting",
  statusKey: "connecting",
  statusClass: "",
  toasts: [],
  utterances: [],
  partialResults: {},
  japaneseLines: [],
  japanesePartials: {},
  speakerColorMap: new Map(),
  listeningSince: null,
  pausedElapsed: 0,
  sessionListVersion: 0,
  overlayVisible: false,
  overlaySettings: loadOverlaySettings(),
  nextUtteranceId: 1,
};

function reducer(state, action) {
  switch (action.type) {
    case "STATUS": {
      const d = action.payload;
      const isListening = d.listening;
      const isPaused = d.paused || false;

      let statusKey, statusParams, statusClass;
      if (d.statusKey) {
        statusKey = d.statusKey;
        statusParams = d.statusParams;
        statusClass = d.statusClass || "";
      } else if (isListening && !isPaused) {
        statusKey = "listening";
        statusParams = { source: d.audioSource };
        statusClass = "listening";
      } else if (isListening && isPaused) {
        statusKey = "paused";
        statusClass = "paused";
      } else {
        statusKey = "stopped";
        statusClass = "";
      }

      let listeningSince = state.listeningSince;
      let pausedElapsed = state.pausedElapsed;

      if (!isListening) {
        // Stopped — keep partialResults so final utterance can clear it naturally
        listeningSince = null;
        pausedElapsed = 0;
        return {
          ...state,
          isListening,
          isPaused,
          currentSessionId: null,
          pendingAction: false,
          statusKey,
          statusParams,
          statusClass,
          listeningSince,
          pausedElapsed,
          japaneseLines: [],
          japanesePartials: {},
        };
      } else if (!state.isListening) {
        // Just started — keep utterances if resuming a selected session
        const isResume = state.selectedSessionId && state.selectedSessionId === d.sessionId;
        return {
          ...state,
          isListening,
          isPaused,
          currentSessionId: d.sessionId,
          selectedSessionId: null,
          selectedSessionData: null,
          pendingAction: false,
          statusKey,
          statusParams,
          statusClass,
          partialResults: {},
          japaneseLines: [],
          japanesePartials: {},
          utterances: isResume ? state.utterances : [],
          speakerColorMap: isResume ? state.speakerColorMap : new Map(),
          listeningSince: Date.now(),
          pausedElapsed: 0,
        };
      } else if (isPaused && !state.isPaused) {
        // Just paused — accumulate elapsed so far
        pausedElapsed += listeningSince ? Date.now() - listeningSince : 0;
        listeningSince = null;
      } else if (!isPaused && state.isPaused) {
        // Resumed
        listeningSince = Date.now();
      }

      return {
        ...state,
        isListening,
        isPaused,
        currentSessionId: isListening ? d.sessionId : null,
        pendingAction: false,
        statusKey,
        statusParams,
        statusClass,
        listeningSince,
        pausedElapsed,
      };
    }
    case "UTTERANCE": {
      const d = action.payload;
      const newMap = new Map(state.speakerColorMap);
      getSpeakerIndex(d.speaker, newMap);
      const source = d.source || "mic";
      const nextPartials = {
        ...state.partialResults,
        // Keep entry mounted — PartialUtterance hides itself via utterance event
        [source]: { source, originalText: "", translatedText: "", speaker: d.speaker || null },
      };
      return {
        ...state,
        utterances: [...state.utterances, { ...d, _clientId: state.nextUtteranceId }],
        nextUtteranceId: state.nextUtteranceId + 1,
        partialResults: nextPartials,
        speakerColorMap: newMap,
      };
    }
    case "PARTIAL": {
      const d = action.payload;
      const source = d.source || "mic";
      return {
        ...state,
        partialResults: {
          ...state.partialResults,
          [source]: d,
        },
      };
    }
    case "TRANSCRIPT_LINE": {
      const d = action.payload;
      const source = d.source || "mic";
      if (d.final) {
        const nextPartials = { ...state.japanesePartials };
        delete nextPartials[source];
        return {
          ...state,
          japaneseLines: [...state.japaneseLines, { ...d, source }].slice(-200),
          japanesePartials: nextPartials,
        };
      }
      return {
        ...state,
        japanesePartials: {
          ...state.japanesePartials,
          [source]: { ...d, source },
        },
      };
    }
    case "ERROR": {
      const err = action.payload;
      const id = Date.now() + Math.random();
      return {
        ...state,
        pendingAction: false,
        statusKey: "stopped",
        statusClass: "",
        toasts: [...state.toasts, { id, key: err.key || null, params: err.params, message: err.message || null, type: "error" }],
      };
    }
    case "CONNECTED":
      if (!state.isListening) {
        return { ...state, statusKey: "connected", statusClass: "" };
      }
      return state;
    case "DISCONNECTED":
      return {
        ...state,
        isListening: false,
        isPaused: false,
        pendingAction: false,
        statusKey: "disconnected",
        statusClass: "error",
        listeningSince: null,
        pausedElapsed: 0,
        japaneseLines: [],
        japanesePartials: {},
      };
    case "TOAST": {
      const id = Date.now() + Math.random();
      return {
        ...state,
        toasts: [...state.toasts, { id, message: action.payload.message, type: action.payload.type || "" }],
      };
    }
    case "DISMISS_TOAST":
      return { ...state, toasts: state.toasts.filter((t) => t.id !== action.payload) };
    case "SET_PENDING":
      return { ...state, pendingAction: true };
    case "CLEAR_TRANSCRIPT":
      return { ...state, utterances: [], partialResults: {}, japaneseLines: [], japanesePartials: {}, speakerColorMap: new Map(), nextUtteranceId: 1 };
    case "SELECT_SESSION": {
      const { sessionId, sessionData, utterances } = action.payload;
      const newMap = new Map();
      let nextId = state.nextUtteranceId;
      const taggedUtterances = utterances.map((u) => {
        const speaker = u.speaker || u.original_speaker;
        if (speaker) getSpeakerIndex(speaker, newMap);
        return { ...u, _clientId: u.id || nextId++ };
      });
      return {
        ...state,
        selectedSessionId: sessionId,
        selectedSessionData: sessionData,
        utterances: taggedUtterances,
        partialResults: {},
        japaneseLines: [],
        japanesePartials: {},
        speakerColorMap: newMap,
        nextUtteranceId: nextId,
      };
    }
    case "DESELECT_SESSION":
      return {
        ...state,
        selectedSessionId: null,
        selectedSessionData: null,
        utterances: [],
        partialResults: {},
        japaneseLines: [],
        japanesePartials: {},
        speakerColorMap: new Map(),
        nextUtteranceId: 1,
      };
    case "UPDATE_SESSION_DATA":
      return { ...state, selectedSessionData: { ...state.selectedSessionData, ...action.payload } };
    case "REFRESH_SESSION_LIST":
      return { ...state, sessionListVersion: state.sessionListVersion + 1 };
    case "TOGGLE_OVERLAY": {
      return { ...state, overlayVisible: !state.overlayVisible };
    }
    case "UPDATE_OVERLAY_SETTINGS": {
      const overlaySettings = { ...state.overlaySettings, ...action.payload };
      localStorage.setItem("overlay-settings", JSON.stringify(overlaySettings));
      if (window.electronAPI?.sendOverlaySettings) {
        window.electronAPI.sendOverlaySettings(overlaySettings);
      }
      return { ...state, overlaySettings };
    }
    case "OVERLAY_CLOSED":
      return { ...state, overlayVisible: false };
    default:
      return state;
  }
}

const backendOrigin = import.meta.env.DEV && import.meta.env.VITE_BACKEND_URL
  ? import.meta.env.VITE_BACKEND_URL.replace(/\/$/, "")
  : undefined;

// Module-level singleton — survives StrictMode double-mount and HMR
const socket = io(backendOrigin, { autoConnect: false });

function normalizeSessionPayload(payload) {
  const sessionData = payload?.sessionData || {};
  const utterances = payload?.utterances || sessionData.utterances || [];
  return {
    sessionId: payload?.sessionId,
    sessionData: { ...sessionData, utterances },
    utterances,
  };
}

export function SocketProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const actions = useMemo(() => ({ socket, dispatch }), []);

  // Memoized context slices — only re-create when their specific dependencies change
  const session = useMemo(() => ({
    isListening: state.isListening,
    isPaused: state.isPaused,
    currentSessionId: state.currentSessionId,
    selectedSessionId: state.selectedSessionId,
    selectedSessionData: state.selectedSessionData,
    pendingAction: state.pendingAction,
  }), [state.isListening, state.isPaused, state.currentSessionId, state.selectedSessionId, state.selectedSessionData, state.pendingAction]);

  const transcript = useMemo(() => ({
    utterances: state.utterances,
    partialResults: state.partialResults,
    japaneseLines: state.japaneseLines,
    japanesePartials: state.japanesePartials,
    speakerColorMap: state.speakerColorMap,
  }), [state.utterances, state.partialResults, state.japaneseLines, state.japanesePartials, state.speakerColorMap]);

  const ui = useMemo(() => ({
    statusKey: state.statusKey,
    statusParams: state.statusParams,
    statusClass: state.statusClass,
    toasts: state.toasts,
    overlayVisible: state.overlayVisible,
    overlaySettings: state.overlaySettings,
    sessionListVersion: state.sessionListVersion,
    listeningSince: state.listeningSince,
    pausedElapsed: state.pausedElapsed,
  }), [state.statusKey, state.statusParams, state.statusClass, state.toasts, state.overlayVisible, state.overlaySettings, state.sessionListVersion, state.listeningSince, state.pausedElapsed]);

  useEffect(() => {
    if (!socket.connected && !socket.connecting) socket.connect();

    const fwdOverlay = window.electronAPI?.sendOverlayData;

    socket.on("status", (data) => {
      dispatch({ type: "STATUS", payload: data });
      if (!data.listening && fwdOverlay) {
        fwdOverlay({ type: "clear" });
      }
    });
    socket.on("utterance", (data) => {
      dispatch({ type: "UTTERANCE", payload: data });
      if (fwdOverlay) fwdOverlay({ type: "utterance-clear-partial", payload: data });
    });
    socket.on("partial-result", (data) => {
      dispatch({ type: "PARTIAL", payload: data });
      if (fwdOverlay) fwdOverlay({ type: "partial", payload: data });
    });
    socket.on("transcript-line", (data) => {
      dispatch({ type: "TRANSCRIPT_LINE", payload: data });
    });
    socket.on("session-ended", (data) => {
      dispatch({ type: "STATUS", payload: { listening: false, sessionId: data?.sessionId } });
      if (data?.sessionId) {
        dispatch({ type: "SELECT_SESSION", payload: normalizeSessionPayload(data) });
      }
      dispatch({ type: "REFRESH_SESSION_LIST" });
      if (fwdOverlay) fwdOverlay({ type: "clear" });
    });
    socket.on("error", (data) => dispatch({ type: "ERROR", payload: data }));
    socket.on("connect", () => dispatch({ type: "CONNECTED" }));
    socket.on("disconnect", () => dispatch({ type: "DISCONNECTED" }));

    // If socket connected before useEffect ran (fast localhost), catch up
    if (socket.connected) {
      dispatch({ type: "CONNECTED" });
    }

    // Listen for overlay closed from Electron
    if (window.electronAPI?.onOverlayClosed) {
      window.electronAPI.onOverlayClosed(() => dispatch({ type: "OVERLAY_CLOSED" }));
    }

    // Load overlay settings from server
    fetch("/api/settings/overlay", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (data && typeof data === "object" && !data.error) {
          dispatch({ type: "UPDATE_OVERLAY_SETTINGS", payload: data });
        }
      })
      .catch(() => {});

    return () => {
      socket.off();
    };
  }, []);

  return (
    <SocketActionsContext.Provider value={actions}>
      <SessionContext.Provider value={session}>
        <TranscriptContext.Provider value={transcript}>
          <UIContext.Provider value={ui}>
            {children}
          </UIContext.Provider>
        </TranscriptContext.Provider>
      </SessionContext.Provider>
    </SocketActionsContext.Provider>
  );
}

/** Returns stable { socket, dispatch } — does NOT re-render on state changes */
export function useSocketActions() {
  return useContext(SocketActionsContext);
}

/** Session state: isListening, isPaused, currentSessionId, selectedSessionId, selectedSessionData, pendingAction */
export function useSession() {
  return useContext(SessionContext);
}

/** Transcript state: utterances, partialResults, speakerColorMap */
export function useTranscript() {
  return useContext(TranscriptContext);
}

/** UI state: statusKey, statusParams, statusClass, toasts, overlayVisible, overlaySettings, sessionListVersion, listeningSince, pausedElapsed */
export function useUI() {
  return useContext(UIContext);
}

/** Backward-compatible hook — subscribes to ALL state changes. Prefer granular hooks above. */
export function useSocket() {
  const { socket, dispatch } = useContext(SocketActionsContext);
  const session = useContext(SessionContext);
  const transcript = useContext(TranscriptContext);
  const ui = useContext(UIContext);
  return { socket, state: { ...session, ...transcript, ...ui }, dispatch };
}
