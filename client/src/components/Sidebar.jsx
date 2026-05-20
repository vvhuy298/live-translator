import { ChevronRight, PanelLeft, Trash2, X } from "lucide-react";
import { useState, useEffect, useCallback, useRef } from "react";
import { useSocketActions, useSession, useUI } from "../context/SocketContext";
import { useI18n } from "../i18n/I18nContext";
import { fetchSessions, fetchSession, deleteSession } from "../utils/api";
import { ConfirmDialog } from "./Modal";

function formatDuration(startedAt, endedAt) {
  if (!endedAt) return "";
  const diffMs = new Date(endedAt + "Z") - new Date(startedAt + "Z");
  const mins = Math.floor(diffMs / 60000);
  const secs = Math.floor((diffMs % 60000) / 1000);
  return mins > 0 ? `${mins}m${secs}s` : `${secs}s`;
}

function SidebarItem({ session, isActive, isSelected, disabled, selectMode, checked, onToggleCheck, onClick }) {
  const { t } = useI18n();
  const startDate = new Date(session.started_at + "Z");
  const date = startDate.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const time = startDate.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
  const title = session.title || `${date} ${time}`;
  const duration = formatDuration(session.started_at, session.ended_at);

  const meta = [];
  meta.push(`${date} ${time}`);
  if (duration) meta.push(duration);

  return (
    <div
      className={`lt-session-item ${
        disabled
          ? "opacity-40 cursor-not-allowed"
          : "cursor-pointer"
      } ${
        isSelected
          ? "lt-session-active"
          : `${!disabled ? "lt-session-hover" : ""}`
      }`}
      onClick={disabled ? undefined : onClick}
    >
      {selectMode && (
        <input
          type="checkbox"
          className="accent-(--lt-accent) w-3.5 h-3.5 shrink-0"
          checked={checked}
          onChange={(e) => { e.stopPropagation(); onToggleCheck(session.id); }}
          onClick={(e) => e.stopPropagation()}
        />
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          {isActive && (
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
          )}
          <span className="font-medium text-sm text-(--lt-text)">
            {title}
          </span>
        </div>
        <div className="flex items-center gap-1 mt-0.5 text-[0.7rem] text-(--lt-text-faint)">
          {meta.map((item, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <span className="text-(--lt-text-faint)">·</span>}
              {item}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Sidebar({ onClose }) {
  const { dispatch } = useSocketActions();
  const { isListening, currentSessionId, selectedSessionId } = useSession();
  const { sessionListVersion } = useUI();
  const { t } = useI18n();

  const [sessions, setSessions] = useState([]);
  const [collapsed, setCollapsed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [selectMode, setSelectMode] = useState(false);
  const [checkedIds, setCheckedIds] = useState(new Set());
  const longPressTimer = useRef(null);
  const longPressedRef = useRef(false);

  // Reload sessions on mount, when listening state changes, or when sessionListVersion changes
  useEffect(() => {
    let cancelled = false;
    fetchSessions()
      .then((data) => { if (!cancelled) setSessions(data); })
      .catch(() => { if (!cancelled) setSessions([]); });
    return () => { cancelled = true; };
  }, [isListening, sessionListVersion]);

  const handleLongPress = useCallback((sessionId) => {
    longPressedRef.current = false;
    longPressTimer.current = setTimeout(() => {
      longPressedRef.current = true;
      setSelectMode(true);
      setCheckedIds(new Set([sessionId]));
    }, 500);
  }, []);

  const handleLongPressEnd = useCallback(() => {
    clearTimeout(longPressTimer.current);
  }, []);

  const handleToggleCheck = useCallback((id) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleSelectAll = (checked) => {
    if (checked) {
      setCheckedIds(new Set(sessions.map((s) => s.id)));
    } else {
      setCheckedIds(new Set());
    }
  };

  const handleCancelSelect = () => {
    setSelectMode(false);
    setCheckedIds(new Set());
  };

  const handleBulkDelete = () => {
    if (checkedIds.size === 0) return;
    // Prevent deleting the currently active (recording) session
    if (currentSessionId && checkedIds.has(currentSessionId)) {
      const next = new Set(checkedIds);
      next.delete(currentSessionId);
      setCheckedIds(next);
      if (next.size === 0) return;
    }
    setConfirmDelete("bulk");
  };

  const handleItemClick = async (sessionId) => {
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    if (selectMode) {
      handleToggleCheck(sessionId);
      return;
    }
    if (isListening) return;
    if (selectedSessionId === sessionId) {
      dispatch({ type: "DESELECT_SESSION" });
      return;
    }
    try {
      const data = await fetchSession(sessionId);
      dispatch({
        type: "SELECT_SESSION",
        payload: { sessionId, sessionData: data, utterances: data.utterances || [] },
      });
    } catch {
      // ignore
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    const idsToDelete = confirmDelete === "bulk"
      ? [...checkedIds].filter((id) => id !== currentSessionId)
      : confirmDelete !== currentSessionId ? [confirmDelete] : [];

    // Close dialog & exit select mode immediately
    setConfirmDelete(null);
    setSelectMode(false);
    setCheckedIds(new Set());

    if (idsToDelete.length === 0) return;

    // Delete from server
    try {
      await Promise.all(idsToDelete.map((id) => deleteSession(id)));
    } catch {
      // ignore
    }

    // Clear live tab if not currently recording
    if (!isListening) {
      dispatch({ type: "CLEAR_TRANSCRIPT" });
      dispatch({ type: "DESELECT_SESSION" });
    } else if (selectedSessionId) {
      dispatch({ type: "DESELECT_SESSION" });
    }

    // Trigger session list refresh globally
    dispatch({ type: "REFRESH_SESSION_LIST" });
  };

  const contentVisible = !collapsed;

  return (
    <div
      className="lt-sidebar flex flex-col shrink-0 overflow-hidden"
      style={{
        width: collapsed ? 40 : 220,
        paddingRight: collapsed ? 0 : 12,
        marginRight: 0,
        transition: "width 300ms cubic-bezier(0.4, 0, 0.2, 1), padding-right 300ms cubic-bezier(0.4, 0, 0.2, 1)",
      }}
    >
      {/* Header — matches Header.jsx (pb-3 border-b, no top padding) */}
      <div className="flex items-center gap-2 px-3 h-[52px] border-b border-(--lt-border)">
        <button
          className="lt-header-btn shrink-0"
          onClick={() => onClose ? onClose() : setCollapsed(!collapsed)}
          title={collapsed ? t("showSessions") : t("hideSessions")}
        >
          {collapsed ? (
            <ChevronRight size={16} strokeWidth={2} />
          ) : (
            <PanelLeft size={16} strokeWidth={2} />
          )}
        </button>
        <span
          className="font-semibold text-sm text-(--lt-text-muted) whitespace-nowrap"
          style={{
            opacity: contentVisible ? 1 : 0,
            transition: "opacity 200ms ease",
            pointerEvents: contentVisible ? "auto" : "none",
          }}
        >
          {t("sessions")}
        </span>
      </div>

      {/* Select mode toolbar */}
      {selectMode && (
        <div
          className="flex items-center gap-1.5 px-1 pb-2 text-xs"
          style={{
            opacity: contentVisible ? 1 : 0,
            pointerEvents: contentVisible ? "auto" : "none",
            transition: "opacity 150ms ease",
          }}
        >
          <label className="flex items-center gap-1 text-(--lt-text-muted) cursor-pointer">
            <input
              type="checkbox"
              className="accent-(--lt-accent) w-3.5 h-3.5"
              checked={checkedIds.size === sessions.length && sessions.length > 0}
              onChange={(e) => handleSelectAll(e.target.checked)}
            />
            {t("all")}
          </label>
          <span className="text-(--lt-accent) font-medium text-[0.68rem]">
            {checkedIds.size > 0 ? `${checkedIds.size}` : ""}
          </span>
          <button
            className="inline-flex items-center gap-1 rounded-lg border-none bg-rose-600 px-2 py-1 text-[0.68rem] font-medium text-white transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 hover:bg-rose-700"
            disabled={checkedIds.size === 0}
            onClick={handleBulkDelete}
          >
            <Trash2 size={12} strokeWidth={2.2} aria-hidden="true" />
            {t("delete")}
          </button>
          <button
            className="inline-flex items-center gap-1 bg-(--lt-surface) text-(--lt-text-muted) border border-(--lt-border-subtle) px-2 py-1 rounded-md cursor-pointer text-[0.68rem] transition-all hover:bg-(--lt-surface-hover) active:scale-95"
            onClick={handleCancelSelect}
          >
            <X size={12} strokeWidth={2.2} aria-hidden="true" />
            {t("cancel")}
          </button>
        </div>
      )}

      {/* Session list */}
      <div
        className="flex-1 overflow-y-auto"
        style={{
          opacity: contentVisible ? 1 : 0,
          pointerEvents: contentVisible ? "auto" : "none",
          transition: "opacity 200ms ease",
        }}
      >
        {sessions.length === 0 ? (
          <div className="text-gray-300 dark:text-gray-700 text-center py-10 text-xs">
            {t("noSessions")}
          </div>
        ) : (
          sessions.map((s) => (
            <div
              key={s.id}
              onMouseDown={() => handleLongPress(s.id)}
              onMouseUp={handleLongPressEnd}
              onMouseLeave={handleLongPressEnd}
              onTouchStart={() => handleLongPress(s.id)}
              onTouchEnd={handleLongPressEnd}
              onTouchCancel={handleLongPressEnd}
            >
              <SidebarItem
                session={s}
                isActive={currentSessionId === s.id}
                isSelected={selectedSessionId === s.id}
                disabled={isListening && currentSessionId !== s.id}
                selectMode={selectMode}
                checked={checkedIds.has(s.id)}
                onToggleCheck={handleToggleCheck}
                onClick={() => handleItemClick(s.id)}
              />
            </div>
          ))
        )}
      </div>

      <ConfirmDialog
        open={!!confirmDelete}
        title={confirmDelete === "bulk" ? t("deleteSessions") : t("deleteSession")}
        message={confirmDelete === "bulk"
          ? t("deleteSessionsConfirm", { count: checkedIds.size })
          : t("deleteSessionConfirm")}
        confirmLabel={t("delete")}
        confirmColor="red"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
