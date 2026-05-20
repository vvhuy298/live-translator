import { useEffect, useState } from "react";
import { AudioLines, Captions, CircleCheck, CircleX, Cpu, Save, X } from "lucide-react";
import { useSocketActions } from "../../context/SocketContext";
import { fetchSettings, fetchDevices, saveSettings } from "../../utils/api";
import { LANGUAGE_OPTIONS } from "../../utils/constants";
import { useI18n } from "../../i18n/I18nContext";
import OverlaySettings from "./OverlaySettings";

const selectCls = "lt-select";
const labelCls = "block text-xs text-(--lt-text-muted) mb-1.5 font-semibold uppercase tracking-wider";
const hintCls = "text-xs text-(--lt-text-faint) mt-1";

const UI_LANG_OPTIONS = [
  { value: "en", label: "English" },
  { value: "vi", label: "Tiếng Việt" },
];

const SOURCE_OPTIONS = LANGUAGE_OPTIONS.filter((option) => option.value !== "auto");

function StatusLine({ ok, label }) {
  const Icon = ok ? CircleCheck : CircleX;
  return (
    <div className={`inline-flex items-center gap-2 text-sm font-medium ${ok ? "text-green-500" : "text-amber-500"}`}>
      <Icon size={15} strokeWidth={2.2} aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export default function SettingsModal({ onClose }) {
  const { t, lang, setLang } = useI18n();
  const { dispatch } = useSocketActions();
  const [activeTab, setActiveTab] = useState("engine");
  const [openaiApiKey, setOpenaiApiKey] = useState("");
  const [openaiRealtimeModel, setOpenaiRealtimeModel] = useState("gpt-realtime-translate");
  const [openaiWhisperModel, setOpenaiWhisperModel] = useState("gpt-realtime-whisper");
  const [meetingSourceLanguage, setMeetingSourceLanguage] = useState("ja");
  const [meetingTargetLanguage, setMeetingTargetLanguage] = useState("vi");
  const [meetingAudioSampleRate, setMeetingAudioSampleRate] = useState(24000);
  const [meetingAudioChunkMs, setMeetingAudioChunkMs] = useState(40);
  const [ffmpegAvailable, setFfmpegAvailable] = useState(true);
  const [audiocapAvailable, setAudiocapAvailable] = useState(false);
  const [deviceCount, setDeviceCount] = useState(0);

  useEffect(() => {
    fetchSettings().then((settings) => {
      setOpenaiApiKey(settings.openaiApiKey || "");
      setOpenaiRealtimeModel(settings.openaiRealtimeModel || "gpt-realtime-translate");
      setOpenaiWhisperModel(settings.openaiWhisperModel || "gpt-realtime-whisper");
      setMeetingSourceLanguage(settings.meetingSourceLanguage || "ja");
      setMeetingTargetLanguage(settings.meetingTargetLanguage || settings.targetLanguage || "vi");
      setMeetingAudioSampleRate(Number(settings.meetingAudioSampleRate) || 24000);
      setMeetingAudioChunkMs(Number(settings.meetingAudioChunkMs) || 40);
    }).catch(() => {});

    fetchDevices().then((devData) => {
      setFfmpegAvailable(devData.ffmpegAvailable !== false);
      setAudiocapAvailable(!!devData.audiocapAvailable);
      setDeviceCount((devData.input || []).length);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleSave = async () => {
    try {
      await saveSettings({
        audioSource: "system",
        targetLanguage: meetingTargetLanguage,
        systemTargetLanguage: meetingTargetLanguage,
        systemWhisperLanguage: meetingSourceLanguage,
        openaiApiKey: openaiApiKey || null,
        openaiRealtimeModel,
        openaiWhisperModel,
        meetingSourceLanguage,
        meetingTargetLanguage,
        meetingAudioSampleRate: Number(meetingAudioSampleRate) || 24000,
        meetingAudioChunkMs: Number(meetingAudioChunkMs) || 40,
        transcriptionEngine: "openai-realtime-translate",
      });
      dispatch({ type: "TOAST", payload: { message: t("saved"), type: "success" } });
    } catch {
      dispatch({ type: "TOAST", payload: { message: t("saveFailed"), type: "error" } });
    }
  };

  const tabs = [
    { key: "engine", label: t("settingsTabEngine"), icon: Cpu },
    { key: "audio", label: t("settingsTabAudio"), icon: AudioLines },
    { key: "overlay", label: t("settingsTabOverlay"), icon: Captions },
  ];

  return (
    <div className="lt-modal-backdrop">
      <div className="lt-settings-panel" onClick={(event) => event.stopPropagation()}>
        <div className="shrink-0 flex items-center justify-between px-5 pt-4 pb-0">
          <h2 className="text-sm font-semibold text-(--lt-text)">{t("tabSettings")}</h2>
          <div className="flex items-center gap-2">
            <select
              className="lt-select w-auto! py-1! text-xs!"
              value={lang}
              onChange={(event) => setLang(event.target.value)}
            >
              {UI_LANG_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <button onClick={onClose} className="lt-header-btn" aria-label="Close">
              <X size={16} strokeWidth={2.2} />
            </button>
          </div>
        </div>

        <div className="shrink-0 flex gap-1 px-5 py-3 border-b border-(--lt-border-subtle)">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-1.5 cursor-pointer px-3 py-1.5 rounded-md text-xs font-semibold transition-all duration-200 ${
                  activeTab === tab.key
                    ? "bg-(--lt-accent) text-(--lt-accent-fg)"
                    : "text-(--lt-text-muted) hover:text-(--lt-text) hover:bg-(--lt-surface-hover)"
                }`}
              >
                <Icon size={13} strokeWidth={2.2} aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {activeTab === "engine" && (
            <>
              <div className="lt-settings-callout">
                <div className="text-sm font-semibold text-(--lt-text)">OpenAI Realtime Translate</div>
                <p className={hintCls}>{t("openaiMeetingFixedFlow")}</p>
              </div>

              <div>
                <label className={labelCls}>{t("openaiApiKey")}</label>
                <input
                  type="password"
                  className={selectCls}
                  value={openaiApiKey}
                  onChange={(event) => setOpenaiApiKey(event.target.value)}
                  placeholder={t("enterOpenAIApiKey")}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>{t("openaiRealtimeModel")}</label>
                  <input
                    className={selectCls}
                    value={openaiRealtimeModel}
                    onChange={(event) => setOpenaiRealtimeModel(event.target.value)}
                  />
                  <p className={hintCls}>{t("openaiRealtimeModelHint")}</p>
                </div>
                <div>
                  <label className={labelCls}>{t("openaiWhisperModel")}</label>
                  <input
                    className={selectCls}
                    value={openaiWhisperModel}
                    onChange={(event) => setOpenaiWhisperModel(event.target.value)}
                  />
                  <p className={hintCls}>{t("openaiWhisperModelHint")}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>{t("whisperLanguage")}</label>
                  <select
                    className={selectCls}
                    value={meetingSourceLanguage}
                    onChange={(event) => setMeetingSourceLanguage(event.target.value)}
                  >
                    {SOURCE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>{t("targetLanguage")}</label>
                  <select
                    className={selectCls}
                    value={meetingTargetLanguage}
                    onChange={(event) => setMeetingTargetLanguage(event.target.value)}
                  >
                    {SOURCE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>{t("sampleRate")}</label>
                  <input
                    type="number"
                    min="8000"
                    step="1000"
                    className={selectCls}
                    value={meetingAudioSampleRate}
                    onChange={(event) => setMeetingAudioSampleRate(event.target.value)}
                  />
                </div>
                <div>
                  <label className={labelCls}>{t("chunkMs")}</label>
                  <input
                    type="number"
                    min="20"
                    step="10"
                    className={selectCls}
                    value={meetingAudioChunkMs}
                    onChange={(event) => setMeetingAudioChunkMs(event.target.value)}
                  />
                </div>
              </div>
            </>
          )}

          {activeTab === "audio" && (
            <>
              <div className="lt-settings-callout">
                <div className="text-sm font-semibold text-(--lt-text)">{t("systemAudio")}</div>
                <p className={hintCls}>{t("openaiMeetingModeHint")}</p>
              </div>
              <div className="space-y-3">
                <StatusLine
                  ok={audiocapAvailable}
                  label={audiocapAvailable ? t("systemAudioReady") : t("systemAudioMissing")}
                />
                <StatusLine
                  ok={ffmpegAvailable}
                  label={ffmpegAvailable ? t("ffmpegReady") : t("ffmpegMissing")}
                />
                <p className={hintCls}>{t("inputDeviceCount", { count: deviceCount })}</p>
              </div>
            </>
          )}

          {activeTab === "overlay" && <OverlaySettings />}
        </div>

        <div className="shrink-0 flex justify-end gap-2 px-5 py-3 border-t border-(--lt-border-subtle)">
          <button onClick={onClose} className="lt-btn lt-btn-secondary">
            {t("cancel")}
          </button>
          <button onClick={handleSave} className="lt-btn lt-btn-primary">
            <Save size={15} strokeWidth={2.2} aria-hidden="true" />
            {t("saveSettings")}
          </button>
        </div>
      </div>
    </div>
  );
}
