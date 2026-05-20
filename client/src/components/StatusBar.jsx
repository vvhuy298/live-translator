import { CircleCheck, CirclePause, CircleStop, LoaderCircle, Radio, TriangleAlert, WifiOff } from "lucide-react";
import { useUI } from "../context/SocketContext";
import { useI18n } from "../i18n/I18nContext";

const base = "inline-flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-full font-medium transition-all duration-300";

const variants = {
  listening:    `${base} bg-cyan-100 dark:bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 animate-[pulse-glow_2s_ease-in-out_infinite]`,
  error:        `${base} bg-rose-100 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400`,
  paused:       `${base} bg-amber-100 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400`,
  "":           `${base} bg-gray-100 dark:bg-white/5 text-gray-500 dark:text-gray-500`,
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
