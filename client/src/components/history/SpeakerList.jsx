import { PenLine } from "lucide-react";
import { getSpeakerIndex } from "../../utils/speakerColors";
import { useI18n } from "../../i18n/I18nContext";

export default function SpeakerList({ speakers, aliases, speakerColorMap, onRenameSpeaker }) {
  const { t } = useI18n();
  if (speakers.length === 0) return null;

  const speakerName = (s) => {
    const idx = getSpeakerIndex(s, speakerColorMap);
    return aliases[s] || `${t("speaker")} ${idx + 1}`;
  };

  return (
    <>
      {speakers.map((s) => {
        const idx = getSpeakerIndex(s, speakerColorMap);
        return (
          <div key={s} className={`speaker-${idx} flex items-center gap-1.5`}>
            <span className="w-2 h-2 rounded-full shrink-0 bg-(--speaker-color,#444) shadow-[0_0_5px_var(--speaker-color)]" />
            <span className="text-xs text-gray-700 dark:text-gray-300">{speakerName(s)}</span>
            <button
              className="bg-transparent border-none cursor-pointer p-1 rounded opacity-35 transition-opacity hover:opacity-100 hover:bg-gray-100/60 dark:hover:bg-white/5 text-gray-500 dark:text-gray-400"
              onClick={() => onRenameSpeaker(s, speakerName(s))}
              title={t("rename")}
              aria-label={t("rename")}
            >
              <PenLine size={12} strokeWidth={2} />
            </button>
          </div>
        );
      })}
    </>
  );
}
