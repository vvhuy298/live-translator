import { useState, useEffect, useCallback, memo } from "react";
import { ArrowRight, CirclePause, CirclePlay, CircleStop, Download, PenLine, Plus, Trash2 } from "lucide-react";
import { useSocketActions, useSession, useUI } from "../../context/SocketContext";
import { useI18n } from "../../i18n/I18nContext";
import { deleteSession, renameSession, downloadSessionExport, fetchSettings, saveSettings } from "../../utils/api";
import { LANGUAGE_OPTIONS } from "../../utils/constants";
import { ConfirmDialog, PromptDialog } from "../Modal";

const btnBase = "lt-btn";
const btnAction = "lt-icon-btn";
const sCls = "lt-select";
const arrowCls = "flex items-center justify-center text-(--lt-text-faint)";

// Chờ đủ lâu để stop() (bao gồm graceful session.close handshake, budget nội bộ tối đa
// SESSION_CLOSE_GRACE_MS+700=1500ms phía server) hoàn tất TRƯỚC khi mở kết nối mới — tránh 2 kết
// nối OpenAI song song. 2000ms = 1500ms budget nội bộ + margin cho round-trip socket/xử lý server.
// Xem src/openai/realtime-translate-session.js SESSION_CLOSE_GRACE_MS.
const NEW_MEETING_RESTART_DELAY_MS = 2000;

const LangRow = memo(function LangRow({ sourceVal, onSource, targetVal, onTarget, disabled }) {
  return (
    <>
      <select className={sCls} value={sourceVal} onChange={onSource} disabled={disabled}>
        <option value="auto">Auto</option>
        {LANGUAGE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <span className={arrowCls}>
        <ArrowRight size={14} strokeWidth={2.2} />
      </span>
      <select className={sCls} value={targetVal} onChange={onTarget} disabled={disabled}>
        {LANGUAGE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </>
  );
});

function formatDuration(ms) {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function languageCodeLabel(code) {
  return LANGUAGE_OPTIONS.find((o) => o.value === code)?.label || String(code || "").toUpperCase();
}

export default function Controls() {
  const { socket, dispatch } = useSocketActions();
  const { isListening, isPaused, pendingAction, selectedSessionId, selectedSessionData } = useSession();
  const { listeningSince, pausedElapsed } = useUI();
  const { t } = useI18n();

  const [elapsed, setElapsed] = useState(0);
  const [renameModal, setRenameModal] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [audioSource, setAudioSource] = useState("mic");
  const [micSourceLang, setMicSourceLang] = useState("auto");
  const [micTargetLang, setMicTargetLang] = useState("vi");
  const [sysSourceLang, setSysSourceLang] = useState("auto");
  const [sysTargetLang, setSysTargetLang] = useState("vi");
  const [transcriptionEngine, setTranscriptionEngine] = useState("openai-realtime-translate");
  useEffect(() => {
    fetchSettings()
      .then((s) => {
        const defTarget = s.meetingTargetLanguage || s.targetLanguage || "vi";
        setAudioSource(s.audioSource || "system");
        setTranscriptionEngine(
          ["openai-realtime-translate", "openai-realtime-whisper"].includes(s.transcriptionEngine)
            ? s.transcriptionEngine
            : "openai-realtime-translate",
        );
        setMicSourceLang(s.micWhisperLanguage || "auto");
        setMicTargetLang(s.micTargetLanguage || defTarget);
        setSysSourceLang(s.meetingSourceLanguage || s.systemWhisperLanguage || "ja");
        setSysTargetLang(s.meetingTargetLanguage || s.systemTargetLanguage || defTarget);
      })
      .catch(() => {});
  }, []);

  const quickSave = (patch) => {
    saveSettings(patch).catch(() => {});
  };

  useEffect(() => {
    if (!isListening) {
      setElapsed(0);
      return;
    }
    const calc = () => (listeningSince ? Date.now() - listeningSince : 0) + pausedElapsed;
    setElapsed(calc());
    if (!listeningSince) return; // paused — no ticking
    const id = setInterval(() => setElapsed(calc()), 1000);
    return () => clearInterval(id);
  }, [isListening, listeningSince, pausedElapsed]);

  const emit = useCallback((event, payload = {}) => {
    if (pendingAction) return;
    dispatch({ type: "SET_PENDING" });
    socket.emit(event, payload);
  }, [pendingAction, dispatch, socket]);

  const handleToggle = useCallback(() => {
    if (pendingAction) return;
    dispatch({ type: "SET_PENDING" });
    if (isListening) {
      socket.emit("stop-listening");
    } else if (selectedSessionId) {
      socket.emit("start-listening", { sessionId: selectedSessionId });
    } else {
      socket.emit("start-listening");
    }
  }, [pendingAction, isListening, selectedSessionId, dispatch, socket]);

  const handleNewMeeting = useCallback(() => {
    if (pendingAction) return;
    dispatch({ type: "SET_PENDING" });
    socket.emit("stop-listening");
    dispatch({ type: "CLEAR_TRANSCRIPT" });
    setTimeout(() => socket.emit("start-listening"), NEW_MEETING_RESTART_DELAY_MS);
  }, [pendingAction, dispatch, socket]);

  const loadingCls = pendingAction ? " btn-loading" : "";
  const lCls = "lt-control-label";
  const isOpenAIRealtime = transcriptionEngine === "openai-realtime-translate";
  const meetingSourceLabel = languageCodeLabel(sysSourceLang);
  const meetingTargetLabel = languageCodeLabel(sysTargetLang);

  return (
    <>
      <div className="lt-control-strip">
        <div className={isOpenAIRealtime ? "lt-control-meta" : "lt-control-meta lt-control-meta-grid"}>
          {isOpenAIRealtime ? (
            <>
              <div className="lt-lang-pair">
                <span className="lt-chip">{meetingSourceLabel}</span>
                <ArrowRight size={14} strokeWidth={2.2} className="lt-chip-arrow" aria-hidden="true" />
                <span className="lt-chip">{meetingTargetLabel}</span>
              </div>
              <span className="lt-engine-chip">openai-realtime</span>
              <span className="lt-chip">system audio</span>
            </>
          ) : (
          <>

          {/* Mic row */}
          {audioSource !== "system" && <>
            <span className={lCls}>Mic</span>
            <LangRow disabled={isListening}
              sourceVal={micSourceLang} onSource={(e) => { setMicSourceLang(e.target.value); quickSave({ micWhisperLanguage: e.target.value }); }}
              targetVal={micTargetLang}  onTarget={(e) => { setMicTargetLang(e.target.value); quickSave({ micTargetLanguage: e.target.value, targetLanguage: e.target.value }); }}
            />
          </>}

          {/* Sys row */}
          {audioSource !== "mic" && <>
            <span className={lCls}>Sys</span>
            <LangRow disabled={isListening}
              sourceVal={sysSourceLang} onSource={(e) => { setSysSourceLang(e.target.value); quickSave({ systemWhisperLanguage: e.target.value }); }}
              targetVal={sysTargetLang}  onTarget={(e) => { setSysTargetLang(e.target.value); quickSave({ systemTargetLanguage: e.target.value }); }}
            />
          </>}
          </>
          )}
        </div>

        <div className="lt-control-spacer" />

      <button
        className={`${btnBase} ${isListening ? "lt-btn-recording" : "lt-btn-primary"}${loadingCls}`}
        disabled={pendingAction}
        onClick={handleToggle}
      >
        {isListening ? <CircleStop size={16} strokeWidth={2.2} /> : <CirclePlay size={16} strokeWidth={2.2} />}
        {isListening ? t("stop") : selectedSessionId ? t("resume") : t("start")}
      </button>

      {!isListening && selectedSessionId && (
        <>
          <button
            className={`${btnBase} lt-btn-secondary`}
            onClick={() => dispatch({ type: "DESELECT_SESSION" })}
          >
            <Plus size={16} strokeWidth={2.2} />
            {t("newSession")}
          </button>
          <div className="flex items-center gap-0.5">
            <button className={btnAction} title={t("rename")} onClick={() => {
              const d = selectedSessionData;
              const title = d?.title || new Date(d?.started_at + "Z").toLocaleString("en-US");
              setRenameModal({ value: title });
            }}>
              <PenLine size={16} strokeWidth={2} />
            </button>
            <button
              className={btnAction}
              title={t("export")}
              aria-label={t("export")}
              onClick={async () => {
                try {
                  await downloadSessionExport(selectedSessionId);
                } catch {
                  dispatch({ type: "TOAST", payload: { message: t("exportFailed"), type: "error" } });
                }
              }}
            >
              <Download size={16} strokeWidth={2} />
            </button>
            <button className={`${btnAction} hover:text-red-500! dark:hover:text-red-400!`} title={t("delete")} onClick={() => setConfirmDelete(true)}>
              <Trash2 size={16} strokeWidth={2} />
            </button>
          </div>
        </>
      )}

      {isListening && !isPaused && (
        <button
          className={`${btnBase} bg-amber-500 hover:bg-amber-600${loadingCls}`}
          disabled={pendingAction}
          onClick={() => emit("pause-listening")}
        >
          <CirclePause size={16} strokeWidth={2.2} />
          {t("pause")}
        </button>
      )}

      {isListening && isPaused && (
        <>
          <button
            className={`${btnBase} bg-emerald-600 hover:bg-emerald-700${loadingCls}`}
            disabled={pendingAction}
            onClick={() => emit("resume-listening")}
          >
            <CirclePlay size={16} strokeWidth={2.2} />
            {t("resume")}
          </button>
          <button
            className={`${btnBase} lt-btn-secondary${loadingCls}`}
            disabled={pendingAction}
            onClick={handleNewMeeting}
          >
            <Plus size={16} strokeWidth={2.2} />
            {t("newMeeting")}
          </button>
        </>
      )}

      {isListening && (
        <span className="lt-timer">
          {formatDuration(elapsed)}
        </span>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title={t("deleteSession")}
        message={t("deleteSessionConfirm")}
        confirmLabel={t("delete")}
        confirmColor="red"
        onConfirm={async () => {
          const id = selectedSessionId;
          setConfirmDelete(false);
          await deleteSession(id);
          dispatch({ type: "DESELECT_SESSION" });
          dispatch({ type: "REFRESH_SESSION_LIST" });
        }}
        onCancel={() => setConfirmDelete(false)}
      />

      <PromptDialog
        open={!!renameModal}
        title={t("renameSession")}
        defaultValue={renameModal?.value || ""}
        onCancel={() => setRenameModal(null)}
        onConfirm={async (newTitle) => {
          setRenameModal(null);
          await renameSession(selectedSessionId, newTitle);
          dispatch({ type: "UPDATE_SESSION_DATA", payload: { title: newTitle } });
          dispatch({ type: "REFRESH_SESSION_LIST" });
        }}
      />
    </div>
  </>
  );
}
