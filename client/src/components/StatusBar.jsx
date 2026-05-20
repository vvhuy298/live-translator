import { CircleCheck, CirclePause, CircleStop, LoaderCircle, Radio, TriangleAlert, WifiOff } from "lucide-react";
import { useUI } from "../context/SocketContext";
import { useI18n } from "../i18n/I18nContext";

const base = "lt-status-pill";

const variants = {
  listening:    `${base} lt-status-live`,
  error:        `${base} lt-status-error`,
  paused:       `${base} lt-status-paused`,
  "":           `${base}`,
};

const statusIcons = {
  connected: CircleCheck,
  connecting: LoaderCircle,
  connectingOpenAI: LoaderCircle,
  disconnected: WifiOff,
  listening: Radio,
  networkSlowDroppingAudio: TriangleAlert,
  noSystemAudioDetected: TriangleAlert,
  paused: CirclePause,
  reconnectingOpenAI: LoaderCircle,
  stopped: CircleStop,
  translating: Radio,
};

export default function StatusBar() {
  const { statusKey, statusParams, statusClass } = useUI();
  const { t } = useI18n();

  const text = statusKey ? t(statusKey, statusParams) : "";
  const Icon = statusIcons[statusKey] || (statusClass === "error" ? TriangleAlert : CircleStop);
  const spinning = statusKey === "connecting" || statusKey === "connectingOpenAI" || statusKey === "reconnectingOpenAI";

  return (
    <div className={variants[statusClass] || variants[""]}>
      <Icon className={`shrink-0${spinning ? " animate-spin" : ""}`} size={13} strokeWidth={2.2} aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}
