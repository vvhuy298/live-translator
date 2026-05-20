import { Captions, Moon, PanelLeft, Settings, Sun } from "lucide-react";
import StatusBar from "./StatusBar";
import { useSocketActions, useTranscript, useUI } from "../context/SocketContext";
import { useTheme } from "../hooks/useTheme";
import { useI18n } from "../i18n/I18nContext";

export default function Header({ onOpenSettings, onToggleSidebar, sidebarOpen }) {
  const [theme, toggleTheme] = useTheme();
  const { t } = useI18n();
  const { dispatch } = useSocketActions();
  const { utterances, partialResults } = useTranscript();
  const { overlayVisible, overlaySettings } = useUI();

  return (
    <header className="lt-header">
      {!sidebarOpen && (
        <button className="lt-header-btn" onClick={onToggleSidebar} title={t("sessions")} aria-label={t("sessions")}>
          <PanelLeft size={17} strokeWidth={2.1} />
        </button>
      )}

      <h1 className="lt-brand">
        <span className="lt-logo-icon">
          <img src="/app-icon.svg" alt="" aria-hidden="true" />
        </span>
        <span className="lt-brand-name">Live Translator</span>
      </h1>

      <div className="lt-header-spacer" />

      <div className="lt-header-actions">
        <StatusBar />
        <button
          className={`lt-header-btn${overlayVisible ? " lt-header-btn-active" : ""}`}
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
          aria-label={t("overlay")}
        >
          <Captions size={17} strokeWidth={2.1} />
        </button>
        <button
          className="lt-header-btn"
          onClick={onOpenSettings}
          title={t("tabSettings")}
          aria-label={t("tabSettings")}
        >
          <Settings size={17} strokeWidth={2.1} />
        </button>
        <button
          className="lt-header-btn"
          onClick={toggleTheme}
          title={t("toggleTheme")}
          aria-label={t("toggleTheme")}
        >
          {theme === "dark" ? <Sun size={18} strokeWidth={2} /> : <Moon size={18} strokeWidth={2} />}
        </button>
      </div>
    </header>
  );
}
