import { useRef, useLayoutEffect, useState } from "react";
import { ArrowDown } from "lucide-react";
import { useI18n } from "../../i18n/I18nContext";

export default function JapanesePanel({ japaneseLines, japanesePartials }) {
  const { t } = useI18n();
  const ref = useRef(null);
  const isAtBottom = useRef(true);
  const [showJumpBtn, setShowJumpBtn] = useState(false);
  const partials = Object.entries(japanesePartials);
  const hasContent = japaneseLines.length > 0 || partials.some(([, p]) => p.originalText);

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
    if (isAtBottom.current) {
      el.scrollTop = el.scrollHeight;
      setShowJumpBtn(false);
    } else {
      setShowJumpBtn(true);
    }
  }, [japaneseLines.length, japanesePartials]);

  function jumpToBottom() {
    if (!ref.current) return;
    ref.current.scrollTop = ref.current.scrollHeight;
    isAtBottom.current = true;
    setShowJumpBtn(false);
  }

  return (
    <aside className="flex min-h-0 flex-col border-l border-(--lt-border-subtle) bg-(--lt-surface)">
      <div className="px-4 py-3 text-xs font-semibold uppercase text-(--lt-text-muted) border-b border-(--lt-border-subtle)">
        {t("japaneseTranscript")}
      </div>
      <div ref={ref} onScroll={handleScroll} className="relative min-h-0 flex-1 overflow-y-auto p-4">
        {!hasContent ? (
          <div className="text-(--lt-text-faint) text-center py-10 text-sm">
            {t("pressStart")}
          </div>
        ) : (
          <>
            {japaneseLines.map((line, i) => (
              <JapaneseLine key={`${line.timestamp || ""}-${i}`} line={line} />
            ))}
            {partials.map(([source, line]) => (
              <JapaneseLine key={source} line={line} partial />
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
    </aside>
  );
}

function JapaneseLine({ line, partial = false }) {
  return (
    <div className={`lt-utterance ${partial ? "lt-utterance-partial opacity-85" : ""}`}>
      <div className="lt-utterance-meta">
        {line.source && <span>{line.source.toUpperCase()}</span>}
        {line.timestamp && <span className="ml-auto tabular-nums">{new Date(line.timestamp).toLocaleTimeString("en-US")}</span>}
      </div>
      <div className="lt-utterance-original">{line.originalText || ""}</div>
    </div>
  );
}
