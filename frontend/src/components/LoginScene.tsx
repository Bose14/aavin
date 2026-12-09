/** Drawn scenery for the login page: sky, hills, a temple tower, trees, cows grazing and a milk tanker. All shapes are plain SVG. */
const TIERS = [150, 128, 108, 90, 74, 58, 44];

function Cow({ x, y, scale = 1, flip = false }: { x: number; y: number; scale?: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -scale : scale} ${scale}) translate(${flip ? -135 : 0} 0)`}>
      <ellipse cx="62" cy="92" rx="62" ry="6" fill="#2f6b2a" opacity="0.25" />
      {[14, 28, 78, 92].map((lx) => (
        <g key={lx}><rect x={lx} y="56" width="10" height="32" rx="4" fill="#fff" /><rect x={lx} y="82" width="10" height="6" rx="2" fill="#3a3a3a" /></g>
      ))}
      <path d="M4 30 C-6 40 -4 62 2 74" stroke="#222" strokeWidth="4" fill="none" strokeLinecap="round" />
      <rect x="0" y="22" width="104" height="46" rx="20" fill="#fff" />
      <path d="M14 24 C30 20 40 28 38 42 C36 56 18 58 10 48 C4 40 6 28 14 24Z" fill="#222" />
      <path d="M62 22 C80 20 98 28 100 42 C98 52 84 56 72 50 C60 44 56 28 62 22Z" fill="#222" />
      <ellipse cx="52" cy="70" rx="8" ry="5" fill="#f4b6c2" />
      <path d="M98 30 C112 34 122 52 122 72 L108 74 C108 60 102 52 94 48Z" fill="#fff" />
      <ellipse cx="118" cy="76" rx="14" ry="11" transform="rotate(25 118 76)" fill="#fff" />
      <path d="M108 70 C112 62 124 62 128 68 C124 74 114 76 108 70Z" fill="#222" />
      <ellipse cx="126" cy="84" rx="7" ry="5" fill="#f4b6c2" />
      <ellipse cx="104" cy="62" rx="5" ry="3" transform="rotate(-30 104 62)" fill="#222" />
      <circle cx="116" cy="72" r="1.8" fill="#111" />
    </g>
  );
}

function Tree({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <rect x="-5" y="-30" width="10" height="40" fill="#6b4a2b" />
      <circle cx="0" cy="-60" r="34" fill="#3f9a45" />
      <circle cx="-26" cy="-42" r="26" fill="#4cab4f" />
      <circle cx="26" cy="-44" r="26" fill="#37893d" />
      <circle cx="-6" cy="-84" r="22" fill="#56b457" />
    </g>
  );
}

function Temple({ x, y }: { x: number; y: number }) {
  let top = 0;
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-90" y="-26" width="180" height="26" fill="#dfe7f2" />
      {[-60, -20, 20, 60].map((dx) => <rect key={dx} x={dx - 7} y="-22" width="14" height="22" rx="7" fill="#9fb4d1" />)}
      {TIERS.map((w, i) => {
        const h = 30; top -= h;
        const el = (
          <g key={w}>
            <path d={`M${-w / 2} ${top + h - 26} L${-w / 2 + 6} ${top - 26} L${w / 2 - 6} ${top - 26} L${w / 2} ${top + h - 26}Z`} fill={i % 2 ? '#e9eef6' : '#f3f6fb'} stroke="#b7c7de" strokeWidth="1" />
            {Array.from({ length: Math.max(2, Math.floor(w / 26)) }).map((_, k, a) => <rect key={k} x={-w / 2 + 10 + (k * (w - 28)) / Math.max(1, a.length - 1)} y={top - 16} width="8" height="12" rx="4" fill="#9fb4d1" />)}
          </g>
        );
        return el;
      })}
      <path d={`M-30 ${top - 26} Q0 ${top - 62} 30 ${top - 26}Z`} fill="#e9eef6" stroke="#b7c7de" />
      {[-14, 0, 14].map((dx) => <rect key={dx} x={dx - 2} y={top - 62} width="4" height={dx === 0 ? 20 : 14} fill="#c9a24a" />)}
    </g>
  );
}

function Tanker({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx="150" cy="104" rx="170" ry="8" fill="#1f3d1f" opacity="0.25" />
      <defs>
        <linearGradient id="tank" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="0.6" stopColor="#e5ebf3" /><stop offset="1" stopColor="#b8c4d4" /></linearGradient>
      </defs>
      <rect x="0" y="12" width="215" height="74" rx="37" fill="url(#tank)" stroke="#aab7c8" />
      <rect x="20" y="52" width="175" height="9" fill="#2f7cf0" opacity="0.85" />
      <rect x="20" y="61" width="175" height="4" fill="#6cbf3c" />
      <text x="107" y="44" textAnchor="middle" fontSize="26" fontStyle="italic" fontWeight="800" fill="#1565d8" fontFamily="Inter, Arial, sans-serif">aavin</text>
      <rect x="95" y="4" width="26" height="10" rx="4" fill="#9aa8bb" />
      <rect x="0" y="82" width="300" height="12" rx="3" fill="#3a465a" />
      <path d="M222 36 L262 36 C274 36 282 44 286 56 L292 84 L222 84Z" fill="#fff" stroke="#aab7c8" />
      <path d="M232 42 L260 42 C268 42 274 48 277 58 L232 58Z" fill="#8cc4f2" />
      <rect x="284" y="70" width="12" height="14" rx="3" fill="#ffd966" />
      {[48, 140, 248].map((cx) => <g key={cx}><circle cx={cx} cy="94" r="17" fill="#232b38" /><circle cx={cx} cy="94" r="8" fill="#9aa8bb" /></g>)}
    </g>
  );
}

export default function LoginScene() {
  return (
    <svg className="login-scene" viewBox="0 0 1600 380" preserveAspectRatio="xMinYMax slice" aria-hidden="true">
      <g fill="#fff" opacity="0.85">
        <ellipse cx="1000" cy="30" rx="70" ry="16" /><ellipse cx="1050" cy="22" rx="46" ry="14" />
        <ellipse cx="1180" cy="70" rx="80" ry="18" /><ellipse cx="1240" cy="60" rx="50" ry="14" />
      </g>
      <path d="M0 250 C240 190 520 270 820 220 C1100 175 1360 250 1600 205 L1600 380 L0 380Z" fill="#a9dc88" opacity="0.7" />
      <g transform="translate(838 0) scale(0.72) translate(-780 110)"><Temple x={780} y={300} /></g>
      <path d="M0 300 C300 250 640 320 960 280 C1220 250 1440 300 1600 270 L1600 380 L0 380Z" fill="#86c95d" />
      <Tree x={70} y={300} s={1.05} /><Tree x={190} y={308} s={0.8} /><Tree x={940} y={296} s={0.9} /><Tree x={1500} y={290} s={1} />
      <path d="M0 335 C320 305 700 350 1040 322 C1300 300 1480 335 1600 318 L1600 380 L0 380Z" fill="#5fb344" />
      <Cow x={40} y={268} scale={0.95} />
      <Cow x={190} y={282} scale={0.75} flip />
      <Cow x={290} y={272} scale={0.62} />
      <Tanker x={470} y={248} />
    </svg>
  );
}
