import { getSession, getUtterances, getSpeakerAliases } from "./history.js";

export function exportSessionToMarkdown(sessionId) {
  const session = getSession(sessionId);
  if (!session) return null;

  const utterances = getUtterances(sessionId);
  const aliases = Object.fromEntries(getSpeakerAliases(sessionId).map((a) => [a.speaker, a.alias]));
  const startTime = new Date(session.started_at + "Z");
  const endTime = session.ended_at ? new Date(session.ended_at + "Z") : null;

  let md = `# ${session.title || "Live Translator Session"}\n\n`;
  md += `| Field | Value |\n`;
  md += `| --- | --- |\n`;
  md += `| Started | ${formatDate(startTime)} |\n`;
  md += `| Audio source | ${sourceLabel(session.audio_source)} |\n`;
  md += `| Target language | ${session.target_language} |\n`;

  if (endTime) {
    const durationMs = endTime - startTime;
    md += `| Duration | ${formatDuration(durationMs)} |\n`;
  }

  if (session.device_name) {
    md += `| Device | ${session.device_name} |\n`;
  }

  md += `\n## Transcript\n\n`;

  const speakerIds = [...new Set(utterances.map(u => u.speaker).filter(Boolean))];

  for (const u of utterances) {
    const time = formatTime(new Date(u.timestamp + "Z"));
    const speaker = u.speaker ? (aliases[u.speaker] || `Speaker ${speakerIds.indexOf(u.speaker) + 1}`) : "Speaker";
    const originalLang = u.original_language || "original";
    const translationLang = u.translation_language || session.target_language || "translation";

    md += `### [${time}] ${speaker}\n\n`;
    md += `**Original (${originalLang})**\n\n`;
    md += `${u.original_text || ""}\n\n`;

    if (u.translated_text) {
      md += `**Translation (${translationLang})**\n\n`;
      md += `${u.translated_text}\n\n`;
    }
  }

  md += `---\n\n_Exported at ${formatDate(new Date())}_\n`;

  return { markdown: md, session };
}

function sourceLabel(source) {
  switch (source) {
    case "mic": return "Microphone";
    case "system": return "System Audio";
    case "both": return "Mic + System";
    default: return source;
  }
}

function formatDate(d) {
  return d.toLocaleString("vi-VN", { dateStyle: "long", timeStyle: "short" });
}

function formatTime(d) {
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function formatDuration(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes} phút`;
  return `${seconds} giây`;
}
