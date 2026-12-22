import { useLanguage } from "../i18n/language";
import "./ConfirmSignatureModal.css";

type ConfirmSignatureModalProps = {
  open: boolean;
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export default function ConfirmSignatureModal({
  open,
  title = "Подтверждение",
  message,
  confirmText = "Поставить подпись",
  cancelText = "Отмена",
  onConfirm,
  onCancel,
}: ConfirmSignatureModalProps) {
  const { t } = useLanguage();
  if (!open) return null;

  return (
    <div className="sig-modal-overlay" onClick={onCancel}>
      <div
        className="sig-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <button className="sig-modal-close" onClick={onCancel} aria-label={t("Закрыть")}>
          ×
        </button>

        <div className="sig-modal-icon">✍️</div>

        <div className="sig-modal-content">
          <h3>{title}</h3>
          <p>{message}</p>
        </div>

        <div className="sig-modal-actions">
          <button className="sig-btn sig-btn-secondary" onClick={onCancel}>
            {cancelText}
          </button>
          <button className="sig-btn sig-btn-primary" onClick={onConfirm}>
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}