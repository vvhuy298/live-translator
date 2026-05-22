import { useRef, useLayoutEffect, useState, memo } from "react";
import { ArrowDown } from "lucide-react";
import { useSession } from "../../context/SocketContext";
import { useI18n } from "../../i18n/I18nContext";
import { getSpeakerIndex } from "../../utils/speakerColors";
import Utterance from "./Utterance";

export default function Transcript({ utterances, speakerColorMap, speakerAliases, partialResults }) {
  const { selectedSessionId, isListening } = useSession();
  const { t } = useI18n();
  const ref = useRef(null);
  const isAtBottom = useRef(true);
  const [showJumpBtn, setShowJumpBtn] = useState(false);
  const partialEntries = Object.entries(partialResults);
  const hasContent = utterances.length > 0 || partialEntries.some(([, p]) => p.originalText || p.translatedText);

  function handleScroll() {
    const el = ref.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    isAtBottom.current = atBottom;
    if (atBottom) setShowJumpBtn(false);
  }

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (isListening || isAtBottom.current) {
      el.scrollTop = el.scrollHeight;
      setShowJumpBtn(false);
    } else {
      setShowJumpBtn(true);
    }
  }, [utterances.length, partialResults, isListening]);

  function jumpToBottom() {
    if (!ref.current) return;
    ref.current.scrollTop = ref.current.scrollHeight;
    isAtBottom.current = true;
    setShowJumpBtn(false);
  }

  return (
    <div
      className="lt-transcript"
      ref={ref}
      onScroll={handleScroll}
    >
      {!hasContent ? (
        <div className="text-(--lt-text-faint) text-center py-15 text-sm">
          {selectedSessionId ? t("pressResume") : t("pressStart")}
        </div>
      ) : (
        <>
          {utterances.map((u, i) => (
            <Utterance
              key={u._clientId || u.id || i}
              data={u}
              speakerColorMap={speakerColorMap}
              speakerName={u.speaker && speakerAliases?.[u.speaker] ? speakerAliases[u.speaker] : undefined}
            />
          ))}
          {partialEntries.map(([source, data]) => (
            <PartialUtterance key={source} data={data} speakerColorMap={speakerColorMap} />
          ))}
        </>
      )}
      {showJumpBtn && (
        <button
          onClick={jumpToBottom}
          className="sticky bottom-2 left-full -translate-x-full lt-btn lt-btn-primary"
        >
          <ArrowDown size={14} strokeWidth={2.2} />
          {t("newMessages")}
        </button>
      )}
    </div>
  );
}

const PartialUtterance = memo(function PartialUtterance({ data, speakerColorMap }) {
  const { t } = useI18n();
  const idx = getSpeakerIndex(data.speaker, speakerColorMap);
  const speaker = data.speaker ? `${t("speaker")} ${idx + 1}` : t("speaker");
  const hasText = !!(data.originalText || data.translatedText);
  if (!hasText) return null;

  return (
    <div className={`speaker-${idx} lt-utterance lt-utterance-partial opacity-85`}>
      <div className="lt-utterance-meta">
        <span>{speaker}</span>
        {data.source && data.source !== "mic" && (
          <span>
            {data.source.toUpperCase()}
          </span>
        )}
      </div>
      <div className="lt-utterance-original">{data.originalText || ""}</div>
      {data.translatedText && (
        <div className="lt-utterance-translation">{data.translatedText}</div>
      )}
    </div>
  );
}, (prev, next) =>
  prev.data === next.data &&
  prev.speakerColorMap === next.speakerColorMap
);
