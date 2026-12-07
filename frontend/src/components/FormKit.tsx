import type { FormEvent, ReactNode } from 'react';

/** A one-line form in a card: fields side by side, the submit button last. */
export function FormBar({ onSubmit, children }: { onSubmit: (e: FormEvent) => void; children: ReactNode }) {
  return <form onSubmit={onSubmit} className="card form-bar">{children}</form>;
}

/** Label above a control. Put a `<input className="field-input">` (or select) inside. */
export function Field({ label, size, children }: { label: ReactNode; size?: 'sm' | 'grow'; children: ReactNode }) {
  return (
    <label className={`field${size ? ` field--${size}` : ''}`}>
      {label}
      {children}
    </label>
  );
}

/** Card that scrolls sideways on narrow screens, for an entry grid (`<table className="data-grid">`). */
export function GridCard({ children, title }: { children: ReactNode; title?: ReactNode }) {
  return (
    <div className="card table-scroll">
      {title && <h2 style={{ fontSize: '0.95rem', margin: '12px 12px 4px' }}>{title}</h2>}
      {children}
    </div>
  );
}
