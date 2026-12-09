import aavinLogo from '../assets/aavin-logo.png';
import fieldImg from '../assets/login/field.webp';
import templeImg from '../assets/login/temple.webp';

/* Login scenery: the pasture photo and temple picture are blended with masks; the Aavin tanker, sky details, wave and skyline are drawn as SVG. */
function TankerArt() {
  return (
    <g>
      <ellipse cx="150" cy="104" rx="175" ry="8" fill="#1d3b1e" opacity="0.28" />
      <rect x="0" y="86" width="302" height="12" rx="3" fill="#2d3646" />
      <rect x="6" y="14" width="224" height="78" rx="39" fill="url(#tank)" stroke="#9fb0c6" strokeWidth="1" />
      <path d="M26 24 C80 14 160 14 214 24" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" opacity="0.8" />
      <rect x="6" y="62" width="224" height="8" fill="#2f7cf0" />
      <rect x="6" y="70" width="224" height="4" fill="#6cbf3c" />
      <clipPath id="tankLogo"><ellipse cx="118" cy="44" rx="42" ry="19" /></clipPath>
      <image href={aavinLogo} x="72" y="25" width="92" height="38" clipPath="url(#tankLogo)" preserveAspectRatio="xMidYMid slice" />
      <rect x="104" y="6" width="28" height="12" rx="5" fill="#8fa0b6" /><rect x="110" y="2" width="16" height="6" rx="2" fill="#6f8099" />
      <rect x="230" y="40" width="10" height="46" fill="#cfd8e5" />
      <path d="M240 38 L284 38 C296 38 304 46 308 60 L314 86 L240 86Z" fill="url(#cab)" stroke="#9fb0c6" strokeWidth="1" />
      <path d="M248 44 L282 44 C290 44 296 50 299 62 L248 62Z" fill="url(#glass)" />
      <rect x="296" y="66" width="18" height="8" rx="2" fill="#2d3646" /><rect x="306" y="70" width="10" height="9" rx="2" fill="#ffe08a" />
      <rect x="244" y="68" width="20" height="3" rx="1.5" fill="#b8c5d8" />
      <rect x="312" y="84" width="8" height="8" rx="2" fill="#3a465a" />
      {[48, 112, 264].map((cx) => <g key={cx}><path d={`M${cx - 24} 90 A24 24 0 0 1 ${cx + 24} 90Z`} fill="#c9d3e1" opacity="0.9" /><circle cx={cx} cy="96" r="18" fill="#1f2530" /><circle cx={cx} cy="96" r="10" fill="#a8b4c6" /><circle cx={cx} cy="96" r="3.5" fill="#5f6d82" /></g>)}
    </g>
  );
}

function Leaf({ x, y, r = 0, s = 1 }: { x: number; y: number; r?: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} filter="url(#skyBlur)">
      <path d="M0 0 C30 -30 90 -34 130 -10 C100 30 40 40 0 0Z" fill="url(#skyLeaf)" /><path d="M6 0 C40 -8 80 -12 126 -10" stroke="#d6f0b8" strokeWidth="1.4" fill="none" opacity="0.7" />
    </g>
  );
}

const TankDefs = () => (
  <defs>
    <linearGradient id="tank" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="0.55" stopColor="#e4eaf2" /><stop offset="1" stopColor="#aebbcd" /></linearGradient>
    <linearGradient id="cab" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#c9d4e3" /></linearGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#a9d6f7" /><stop offset="1" stopColor="#5d9bd6" /></linearGradient>
    <linearGradient id="wave" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#8cc8f6" /><stop offset="0.6" stopColor="#2f86ee" /><stop offset="1" stopColor="#1668d8" /></linearGradient>
  </defs>
);

/** Clouds, the soft top curve and blurred leaves; fills the whole 16:9 stage. */
export function LoginSky() {
  return (
    <svg className="ls-sky" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="skyLeaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7fd35a" /><stop offset="1" stopColor="#2f9a3c" /></linearGradient>
        <filter id="skyBlur"><feGaussianBlur stdDeviation="3" /></filter>
        <filter id="skyCloud"><feGaussianBlur stdDeviation="6" /></filter>
      </defs>
      <path d="M690 0 C880 44 1060 40 1200 0Z" fill="#fff" opacity="0.28" />
      <g fill="#fff" filter="url(#skyCloud)" opacity="0.9">
        <ellipse cx="700" cy="250" rx="70" ry="22" /><ellipse cx="760" cy="232" rx="56" ry="22" /><ellipse cx="640" cy="262" rx="52" ry="16" />
        <ellipse cx="60" cy="230" rx="70" ry="20" /><ellipse cx="520" cy="130" rx="60" ry="14" /><ellipse cx="1010" cy="170" rx="90" ry="20" opacity="0.6" />
      </g>
      <Leaf x={-30} y={96} r={32} s={0.9} /><Leaf x={-24} y={690} r={-50} s={0.9} />
      <Leaf x={1620} y={210} r={150} s={0.8} /><Leaf x={1625} y={470} r={-160} s={0.8} />
    </svg>
  );
}

/** Pasture photo + temple picture blended with masks, the tanker and the blue wave. */
export function LoginScene() {
  return (
    <div className="ls-scene" aria-hidden="true">
      <img className="ls-field" src={fieldImg} alt="" />
      <img className="ls-temple" src={templeImg} alt="" />
      <svg className="ls-tanker" viewBox="0 0 322 112"><TankDefs /><TankerArt /></svg>
      <svg className="ls-wave" viewBox="0 0 948 120" preserveAspectRatio="none">
        <path d="M0 78 C240 40 560 100 948 -28 L948 120 L0 120Z" fill="url(#wave)" opacity="0.95" />
        <path d="M0 98 C240 68 560 122 948 12 L948 120 L0 120Z" fill="#fff" opacity="0.92" />
        <path d="M0 84 C240 52 560 106 948 -12" stroke="#fff" strokeWidth="3" fill="none" opacity="0.7" />
      </svg>
    </div>
  );
}

/** Low city silhouette along the bottom right. */
export function LoginSkyline() {
  return (
    <svg className="ls-skyline" viewBox="0 0 510 90" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
      <g fill="#8db6e6" opacity="0.75">
        <rect x="20" y="58" width="40" height="32" /><rect x="64" y="50" width="30" height="40" /><rect x="100" y="62" width="50" height="28" />
        <path d="M156 90 V52 H200 V90Z" /><path d="M162 52 Q178 30 194 52Z" /><rect x="176" y="22" width="4" height="12" />
        <rect x="206" y="60" width="44" height="30" /><rect x="256" y="46" width="34" height="44" /><path d="M262 46 L273 28 L284 46Z" />
        <rect x="296" y="58" width="60" height="32" /><path d="M362 90 V56 H420 V90Z" /><path d="M368 56 Q391 20 414 56Z" /><rect x="389" y="10" width="4" height="14" />
        <rect x="426" y="52" width="40" height="38" /><rect x="470" y="64" width="36" height="26" />
      </g>
      <g fill="#fff" opacity="0.7">{[34, 78, 120, 220, 270, 316, 440].map((x) => <rect key={x} x={x} y="68" width="5" height="7" />)}</g>
    </svg>
  );
}
