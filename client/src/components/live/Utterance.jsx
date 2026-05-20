import { memo } from "react";
import { getSpeakerIndex } from "../../utils/speakerColors";
import { useI18n } from "../../i18n/I18nContext";

function Utterance({ data, speakerColorMap, speakerName }) {
  const { t } = useI18n();
  const idx = getSpeakerIndex(data.speaker, speakerColorMap);
  const speaker = speakerName || (data.speaker ? `${t("speaker")} ${idx + 1}` : t("speaker"));
  const time = new Date(data.timestamp).toLocaleTimeString("en-US");
  const lang = data.originalLanguage || data.original_language;
  const source = data.source;
  const original = data.originalText || data.original_text;
  const translation = data.translatedText || data.translated_text;

  return (
    <div className={`speaker-${idx} lt-utterance`}>
      <div className="lt-utterance-meta">
        <span>{speaker}</span>
        {lang && (
          <span>
            {lang}
          </span>
        )}
        {source && source !== "mic" && (
          <span>
            {source.toUpperCase()}
          </span>
        )}
        <span className="ml-auto tabular-nums">{time}</span>
      </div>
      <div className="lt-utterance-original">{original}</div>
      {translation && (
        <div className="lt-utterance-translation">
          {translation}
        </div>
      )}
    </div>
  );
}

export default memo(Utterance, (prev, next) =>
  prev.data === next.data && prev.speakerName === next.speakerName
);
