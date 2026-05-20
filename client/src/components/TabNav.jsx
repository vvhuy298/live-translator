import { Captions, Settings } from "lucide-react";
import { useI18n } from "../i18n/I18nContext";
import { useSocketActions, useTranscript, useUI } from "../context/SocketContext";

export default function TabNav({ onOpenSettings }) {
  const { t } = useI18n();
  const { dispatch } = useSocketActions();
  const { utterances, partialResults } = useTranscript();
  const { overlayVisible, overlaySettings } = useUI();

  const btnCls = (active) =>
    `border-none px-3 py-1.5 cursor-pointer rounded-xl text-sm font-medium transition-all duration-200 active:scale-95 inline-flex items-center gap-1.5 ${
      active
        ? "bg-indigo-500/10 dark:bg-indigo-500/15 text-indigo-600 dark:text-cyan-400"
        : "bg-transparent text-gray-400 dark:text-gray-600 hover:text-gray-600 dark:hover:text-gray-400 hover:bg-gray-100/50 dark:hover:bg-white/5"
    }`;

  return (
    <nav className="flex items-center gap-1 py-3">
      <div className="ml-auto flex items-center gap-1">
        {/* Overlay toggle */}
        <button
          className={btnCls(overlayVisible)}
          onClick={() => {
            if (window.electronAPI?.toggleOverlay) {
              window.electronAPI.toggleOverlay({
                settings: overlaySettings,
                utterances: utterances.slice(-overlaySettings.maxLines),
                partials: partialResults,
              });
            }
            dispatch({ type: "TOGGLE_OVERLAY" });
          }}
          title={t("overlay")}
        >
          <Captions size={16} strokeWidth={2} />
          {t("overlay")}
        </button>

        {/* Settings button */}
        <button className={btnCls(false)} onClick={onOpenSettings} title={t("tabSettings")}>
          <Settings size={16} strokeWidth={2} />
          {t("tabSettings")}
        </button>
      </div>
    </nav>
  );
}
