import { useEffect, useRef } from "react";
import { useI18n } from "../i18n/I18nContext";

const overlay = "lt-modal-backdrop animate-[fadeIn_150ms_ease-out]";
const panel = "lt-settings-panel w-full! max-w-sm! mx-4 p-5 animate-[scaleIn_150ms_ease-out]";
const btnPrimary = "lt-btn";
const btnCancel = "lt-btn lt-btn-secondary";

function ModalBase({ open, onClose, children }) {
  useEffect(() => {
    if (!open) return;
    const handler = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className={overlay} onMouseDown={onClose}>
      <div className={panel} onMouseDown={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel, confirmColor = "red", onConfirm, onCancel }) {
  const { t } = useI18n();
  const colorMap = {
    red: "lt-btn-recording",
    blue: "lt-btn-primary",
  };

  return (
    <ModalBase open={open} onClose={onCancel}>
      <h3 className="text-base font-bold text-(--lt-text) mb-2">{title}</h3>
      <p className="text-sm text-(--lt-text-muted) mb-5">{message}</p>
      <div className="flex justify-end gap-2">
        <button className={btnCancel} onClick={onCancel}>{t("cancel")}</button>
        <button className={`${btnPrimary} ${colorMap[confirmColor] || colorMap.red}`} onClick={onConfirm}>
          {confirmLabel || t("delete")}
        </button>
      </div>
    </ModalBase>
  );
}

export function PromptDialog({ open, title, defaultValue = "", placeholder = "", onConfirm, onCancel }) {
  const { t } = useI18n();
  const inputRef = useRef(null);

  useEffect(() => {
    if (open && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [open]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const val = inputRef.current?.value.trim();
    if (val) onConfirm(val);
  };

  return (
    <ModalBase open={open} onClose={onCancel}>
      <h3 className="text-base font-bold text-(--lt-text) mb-3">{title}</h3>
      <form onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          type="text"
          defaultValue={defaultValue}
          placeholder={placeholder}
          className="lt-select mb-4"
        />
        <div className="flex justify-end gap-2">
          <button type="button" className={btnCancel} onClick={onCancel}>{t("cancel")}</button>
          <button type="submit" className={`${btnPrimary} lt-btn-primary`}>
            {t("save")}
          </button>
        </div>
      </form>
    </ModalBase>
  );
}
