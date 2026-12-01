import type { CSSProperties, ReactNode } from 'react';

export interface LoadingSpinnerProps {
  /** Size preset ('sm' | 'md' | 'lg' | 'xl') or pixel height for the logos */
  size?: 'sm' | 'md' | 'lg' | 'xl' | number;
  /** Kept for backwards compatibility */
  color?: 'primary' | 'accent' | 'white' | 'currentColor' | string;
  /** Optional visible label beneath or alongside the loader */
  label?: ReactNode;
  /** When true, display loader and label inline horizontally */
  inline?: boolean;
  /** Kept for backwards compatibility */
  smooth?: boolean;
  className?: string;
  style?: CSSProperties;
}

const LOGO_HEIGHT_MAP = {
  sm: 20,
  md: 34,
  lg: 48,
  xl: 60,
} as const;

export function LoadingSpinner({
  size = 'md',
  label,
  inline = false,
  className = '',
  style,
}: LoadingSpinnerProps) {
  const logoHeight = typeof size === 'number' ? size : LOGO_HEIGHT_MAP[size] ?? 34;
  const gapPx = Math.max(10, Math.round(logoHeight * 0.45));
  const xSize = Math.max(13, Math.round(logoHeight * 0.44));
  const barWidth = Math.max(96, Math.round(logoHeight * 4.2));

  const lockup = (
    <div
      className="aavin-collab-loader"
      role="progressbar"
      aria-label={typeof label === 'string' ? label : 'Loading'}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: Math.max(8, Math.round(logoHeight * 0.28)),
      }}
    >
      <div
        className="aavin-collab-lockup"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: gapPx,
        }}
      >
        <img
          src="/aavin-loader-logo.webp"
          alt="Aavin"
          className="aavin-collab-logo aavin-collab-logo-left"
          style={{
            height: logoHeight,
            width: 'auto',
            objectFit: 'contain',
            borderRadius: Math.max(3, Math.round(logoHeight * 0.12)),
          }}
        />
        <span
          className="aavin-collab-x"
          aria-hidden="true"
          style={{
            fontSize: xSize,
            fontWeight: 800,
            color: '#0f172a',
            lineHeight: 1,
            userSelect: 'none',
          }}
        >
          ×
        </span>
        <img
          src="/azhizen-logo.png"
          alt="Azhizen"
          className="aavin-collab-logo aavin-collab-logo-right"
          style={{
            height: Math.round(logoHeight * 0.84),
            width: 'auto',
            objectFit: 'contain',
          }}
        />
      </div>

      <div
        className="aavin-collab-bar-track"
        style={{
          width: barWidth,
          height: logoHeight <= 24 ? 3 : 4,
        }}
      >
        <div className="aavin-collab-bar-fill" />
      </div>
    </div>
  );

  if (!label) {
    return (
      <span
        className={`aavin-spinner-container ${className}`.trim()}
        style={{
          display: inline ? 'inline-flex' : 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          ...style,
        }}
      >
        {lockup}
      </span>
    );
  }

  return (
    <div
      className={`aavin-spinner-container ${inline ? 'inline' : 'vertical'} ${className}`.trim()}
      style={{
        display: inline ? 'inline-flex' : 'flex',
        flexDirection: inline ? 'row' : 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: inline ? '0.65rem' : '0.75rem',
        ...style,
      }}
    >
      {lockup}
      <span
        className="aavin-spinner-label"
        style={{
          fontSize: logoHeight <= 24 ? '0.8rem' : '0.88rem',
          fontWeight: 500,
          color: 'var(--text-muted, #64748b)',
          letterSpacing: '0.015em',
        }}
      >
        {label}
      </span>
    </div>
  );
}

export function LoadingScreen({
  message = 'Loading…',
  size = 'lg',
  color = 'primary',
  fullScreen = true,
}: {
  message?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | number;
  color?: 'primary' | 'accent' | 'white' | 'currentColor' | string;
  fullScreen?: boolean;
}) {
  return (
    <div
      className="aavin-loading-screen"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: fullScreen ? '100vh' : '280px',
        width: '100%',
        backgroundColor: 'var(--bg, #f8fafc)',
        padding: '2rem 1rem',
      }}
    >
      <LoadingSpinner size={size} color={color} label={message} />
    </div>
  );
}

export default LoadingSpinner;
