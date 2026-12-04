import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

/** Wraps page content with the standard GPU-accelerated route-entry animation. */
export function MotionPage({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`motion-page ${className}`.trim()}>{children}</div>;
}

/** Staggers direct children (KPI grids, card groups, filter bars) cleanly without per-page CSS. */
export function MotionStagger({
  children,
  className = '',
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div className={`motion-stagger ${className}`.trim()} style={style}>
      {children}
    </div>
  );
}

/** Individual animated item with optional entrance delay (ms). */
export function MotionItem({
  children,
  delayMs = 0,
  className = '',
  style,
}: {
  children: ReactNode;
  delayMs?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      className={`motion-item ${className}`.trim()}
      style={{ ...(delayMs ? { animationDelay: `${delayMs}ms` } : {}), ...style }}
    >
      {children}
    </div>
  );
}

/** Reusable frosted-glass modal backdrop + spring-pop dialog container. */
export function MotionModal({
  children,
  onClose,
  backdropStyle,
  panelStyle,
  panelClassName = '',
  ariaLabel,
}: {
  children: ReactNode;
  onClose?: () => void;
  backdropStyle?: CSSProperties;
  panelStyle?: CSSProperties;
  panelClassName?: string;
  ariaLabel?: string;
}) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="motion-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        ...backdropStyle,
      }}
    >
      <div
        className={`motion-modal-panel ${panelClassName}`.trim()}
        onClick={(e) => e.stopPropagation()}
        style={panelStyle}
      >
        {children}
      </div>
    </div>
  );
}

/** Smoothly counts up numeric KPI values using requestAnimationFrame (SSR-safe). */
export function AnimatedNumber({
  value,
  decimals = 0,
  suffix = '',
  durationMs = 520,
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  durationMs?: number;
}) {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') {
      setDisplay(value);
      return;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(value);
      return;
    }
    const startVal = 0;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(startVal + (value - startVal) * eased);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, durationMs]);

  const formatted = display.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return (
    <>
      {formatted}
      {suffix}
    </>
  );
}
