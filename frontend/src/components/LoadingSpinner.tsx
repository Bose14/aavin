import type { CSSProperties, ReactNode } from 'react';

export interface LoadingSpinnerProps {
  /** Size in pixels or semantic preset ('sm' = 20, 'md' = 32, 'lg' = 44, 'xl' = 56) */
  size?: 'sm' | 'md' | 'lg' | 'xl' | number;
  /** Color palette option: 'primary' (Aavin blue #258bd6), 'accent' (Aavin green #70b423), 'white', or any CSS color */
  color?: 'primary' | 'accent' | 'white' | 'currentColor' | string;
  /** Optional visible label beneath or alongside the spinner */
  label?: ReactNode;
  /** When true, display spinner and label inline horizontally */
  inline?: boolean;
  /** When true, uses continuous linear rotation instead of 12-step notched rotation */
  smooth?: boolean;
  className?: string;
  style?: CSSProperties;
}

const SIZE_MAP = {
  sm: 20,
  md: 32,
  lg: 44,
  xl: 56,
} as const;

// 12 spokes radiating at 30-degree intervals with decreasing opacities
// exactly matching the iOS-style radial indicator from the user specification
const SPOKES = [
  { angle: 0, opacity: 1.0 },
  { angle: 30, opacity: 0.92 },
  { angle: 60, opacity: 0.84 },
  { angle: 90, opacity: 0.76 },
  { angle: 120, opacity: 0.68 },
  { angle: 150, opacity: 0.60 },
  { angle: 180, opacity: 0.52 },
  { angle: 210, opacity: 0.44 },
  { angle: 240, opacity: 0.36 },
  { angle: 270, opacity: 0.28 },
  { angle: 300, opacity: 0.20 },
  { angle: 330, opacity: 0.12 },
];

function resolveColor(color: string): string {
  if (color === 'primary') return 'var(--primary, #258bd6)';
  if (color === 'accent') return 'var(--accent, #70b423)';
  if (color === 'white') return '#ffffff';
  if (color === 'currentColor') return 'currentColor';
  return color;
}

export function LoadingSpinner({
  size = 'md',
  color = 'primary',
  label,
  inline = false,
  smooth = false,
  className = '',
  style,
}: LoadingSpinnerProps) {
  const pixelSize = typeof size === 'number' ? size : SIZE_MAP[size] ?? 32;
  const strokeColor = resolveColor(color);

  const spinnerSvg = (
    <svg
      className={`aavin-spinner-svg ${smooth ? 'smooth' : ''}`}
      width={pixelSize}
      height={pixelSize}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="progressbar"
      aria-label={typeof label === 'string' ? label : 'Loading'}
      style={{ flexShrink: 0 }}
    >
      {SPOKES.map(({ angle, opacity }) => (
        <line
          key={angle}
          x1="24"
          y1="4.5"
          x2="24"
          y2="13.5"
          stroke={strokeColor}
          strokeWidth="3.6"
          strokeLinecap="round"
          opacity={opacity}
          transform={`rotate(${angle} 24 24)`}
        />
      ))}
    </svg>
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
        {spinnerSvg}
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
        gap: inline ? '0.5rem' : '0.75rem',
        ...style,
      }}
    >
      {spinnerSvg}
      <span
        className="aavin-spinner-label"
        style={{
          fontSize: pixelSize <= 24 ? '0.8rem' : '0.88rem',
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
