import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from '../context/LanguageContext';
export { LoadingSpinner, LoadingScreen, PageLoader } from './LoadingSpinner';
export type { LoadingSpinnerProps } from './LoadingSpinner';

export function InfoTooltip({ text, label = 'More info' }: { text: string; label?: string }) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; placement: 'above' | 'below' } | null>(null);

  const openAtButton = () => {
    const el = btnRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const popWidth = 236;
    const clampedLeft = Math.max(12, Math.min(rect.left + rect.width / 2 - popWidth / 2, window.innerWidth - popWidth - 12));
    const placeBelow = rect.top < 120;
    setPos({
      left: clampedLeft,
      top: placeBelow ? rect.bottom + 8 : rect.top - 8,
      placement: placeBelow ? 'below' : 'above',
    });
  };

  return (
    <span
      className="info-tooltip-wrap"
      onMouseEnter={openAtButton}
      onMouseLeave={() => setPos(null)}
    >
      <button
        ref={btnRef}
        type="button"
        className="info-tooltip-btn"
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation();
          if (pos) setPos(null);
          else openAtButton();
        }}
        onBlur={() => setPos(null)}
      >
        i
      </button>
      {pos && (
        <span
          className="info-tooltip-pop"
          role="tooltip"
          style={{
            position: 'fixed',
            left: pos.left,
            top: pos.top,
            transform: pos.placement === 'above' ? 'translateY(-100%)' : 'none',
          }}
        >
          {text}
        </span>
      )}
    </span>
  );
}

export type BadgeTone = 'green' | 'amber' | 'red' | 'grey' | 'indigo';

export function StatusBadge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return <span className={`status-pill ${tone}`}>{children}</span>;
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  if (!message) return null; // no error: no empty red box
  return (
    <div className="error-banner" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="btn-secondary btn-sm" onClick={onRetry}>
          {t('retry')}
        </button>
      )}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel,
  danger = false,
  loading = false,
  zIndex,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  /** Above other modals when the dialog is opened from inside one (default: the page modal level) */
  zIndex?: number;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  if (!open) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title" style={zIndex ? { zIndex } : undefined}>
      <div className="modal-card">
        <h3 id="confirm-dialog-title" className="modal-title">{title}</h3>
        <p className="modal-body-text">{message}</p>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={loading}>
            {cancelLabel ?? t('cancel')}
          </button>
          <button
            type="button"
            className={danger ? 'btn-danger' : 'btn-primary'}
            style={{ width: 'auto' }}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? t('saving') : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}


/** A figure that is a loss or shortage is shown in red. */
export function Loss({ on, children }: { on: boolean; children: ReactNode }) {
  return on ? <span className="profit-neg">{children}</span> : <>{children}</>;
}
