import { useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { useSocketActions, useSession, useTranscript } from "../../context/SocketContext";
import { useI18n } from "../../i18n/I18nContext";
import { setSpeakerAlias } from "../../utils/api";
import { SOURCE_LABELS_FULL, LANG_LABELS_FULL } from "../../utils/constants";
import { PromptDialog } from "../Modal";
import SpeakerList from "../history/SpeakerList";
import Controls from "./Controls";
import JapanesePanel from "./JapanesePanel";
import Transcript from "./Transcript";

const lbl = "lt-control-label";
const val = "text-xs text-(--lt-text-muted)";

export default function LiveTab() {
  const { dispatch } = useSocketActions();
  const { selectedSessionData, selectedSessionId, isListening } = useSession();
  const { utterances, speakerColorMap, partialResults, japaneseLines, japanesePartials } = useTranscript();
  const { t } = useI18n();
  const [speakerModal, setSpeakerModal] = useState(null);

  const sessionInfo = useMemo(() => {
    if (!selectedSessionData || isListening) return null;
    const d = selectedSessionData;
    const startDate = new Date(d.started_at + "Z");
    const endDate = d.ended_at ? new Date(d.ended_at + "Z") : null;
    let duration = t("inProgress");
    if (endDate) {
      const diffMs = endDate - startDate;
      const mins = Math.floor(diffMs / 60000);
      const secs = Math.floor((diffMs % 60000) / 1000);
      duration = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
    }
    const dateStr = startDate.toLocaleString("en-US", {
      month: "short", day: "numeric", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
    const utts = d.utterances || [];
    const speakers = [...new Set(utts.map((u) => u.speaker).filter(Boolean))];
    // Handle "both" sources with potentially different targets: "vi,en"
    const targetStr = d.target_language?.includes(",")
      ? d.target_language.split(",").map((l) => LANG_LABELS_FULL[l] || l).join(" / ")
      : (LANG_LABELS_FULL[d.target_language] || d.target_language);
    const sourceStr = SOURCE_LABELS_FULL[d.audio_source] || d.audio_source;

    return { dateStr, duration, sourceStr, targetStr, uttCount: utts.length, speakers, aliases: d.speakerAliases || {} };
  }, [selectedSessionData, isListening, t]);

  return (
    <>
      <Controls />
      {sessionInfo && (
        <div className="lt-session-summary">

          {/* Metadata grid */}
          <div className="grid gap-x-4 gap-y-1.5" style={{ gridTemplateColumns: "auto 1fr" }}>
            <span className={lbl}>{t("started")}</span>
            <span className={val}>{sessionInfo.dateStr} <span className="text-(--lt-text-faint) mx-1">·</span> {sessionInfo.duration}</span>

            <span className={lbl}>{t("source")}</span>
            <span className={`${val} inline-flex items-center gap-1`}>
              {sessionInfo.sourceStr}
              <ArrowRight size={13} strokeWidth={2.2} className="text-(--lt-text-faint)" />
              {sessionInfo.targetStr}
            </span>

            <span className={lbl}>{t("utterances")}</span>
            <span className={val}>
              {sessionInfo.uttCount}
              {sessionInfo.speakers.length > 0 &&
                <span className="text-(--lt-text-faint)"> · {sessionInfo.speakers.length} {t("speakers")}</span>}
            </span>
          </div>

          {/* Speakers — horizontal */}
          {sessionInfo.speakers.length > 0 && (
            <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2.5 pt-2.5 border-t border-(--lt-border-subtle)">
              <SpeakerList
                speakers={sessionInfo.speakers}
                aliases={sessionInfo.aliases}
                speakerColorMap={speakerColorMap}
                onRenameSpeaker={(speaker, currentName) => setSpeakerModal({ speaker, currentName })}
              />
            </div>
          )}
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <Transcript utterances={utterances} speakerColorMap={speakerColorMap} speakerAliases={selectedSessionData?.speakerAliases} partialResults={partialResults} />
        <div className="min-h-64 md:min-h-0 md:w-80 lg:w-96">
          <JapanesePanel japaneseLines={japaneseLines} japanesePartials={japanesePartials} />
        </div>
      </div>

      <PromptDialog
        open={!!speakerModal}
        title={t("renameSpeaker", { name: speakerModal?.currentName || "" })}
        defaultValue={speakerModal?.currentName || ""}
        onCancel={() => setSpeakerModal(null)}
        onConfirm={async (newName) => {
          const { speaker, currentName } = speakerModal;
          setSpeakerModal(null);
          if (newName !== currentName) {
            await setSpeakerAlias(selectedSessionId, speaker, newName);
            dispatch({
              type: "SELECT_SESSION",
              payload: {
                sessionId: selectedSessionId,
                sessionData: {
                  ...selectedSessionData,
                  speakerAliases: { ...selectedSessionData.speakerAliases, [speaker]: newName },
                },
                utterances,
              },
            });
          }
        }}
      />
    </>
  );
}
