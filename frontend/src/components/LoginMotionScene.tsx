import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import aavinLogo from '../assets/aavin-logo.png';

interface LoginMotionSceneProps {
  lang: 'en' | 'ta';
}

/**
 * Independent multi-layered Aavin Dairy landscape & motion scene for the Login page.
 * Uses GSAP timelines for articulated cow grazing and milk tanker travel, and GPU-friendly
 * CSS transforms for clouds, trees, grass, birds, and flowing blue waves.
 */
export default function LoginMotionScene({ lang }: LoginMotionSceneProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const cow1HeadRef = useRef<SVGGElement>(null);
  const cow1JawRef = useRef<SVGGElement>(null);
  const cow1TailRef = useRef<SVGGElement>(null);
  const cow1EarRef = useRef<SVGGElement>(null);
  const cow2HeadRef = useRef<SVGGElement>(null);
  const cow2TailRef = useRef<SVGGElement>(null);
  const truckGroupRef = useRef<SVGGElement>(null);
  const truckBodyRef = useRef<SVGGElement>(null);
  const wheelRefs = useRef<Array<SVGGElement | null>>([]);
  const heroTextRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const ctx = gsap.context(() => {
      // Smooth entrance on initial load
      if (heroTextRef.current) {
        gsap.from(heroTextRef.current.children, {
          y: 16,
          opacity: 0,
          duration: 0.75,
          stagger: 0.1,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        });
      }

      // 1. Cow 1 (foreground) natural grazing cycle: head down -> graze/chew -> head up
      if (cow1HeadRef.current) {
        const grazeTl = gsap.timeline({ repeat: -1, repeatDelay: 1.4 });
        grazeTl
          .to(cow1HeadRef.current, {
            rotation: 16,
            y: 4,
            duration: 1.8,
            ease: 'power1.inOut',
            transformOrigin: '75% 28%',
          })
          .to(cow1HeadRef.current, {
            rotation: 18,
            duration: 1.5,
            ease: 'sine.inOut',
          })
          .to(cow1HeadRef.current, {
            rotation: 14,
            duration: 1.3,
            ease: 'sine.inOut',
          })
          .to(cow1HeadRef.current, {
            rotation: 0,
            y: 0,
            duration: 2.1,
            ease: 'power1.inOut',
          });
      }

      // Continuous subtle chewing movement
      if (cow1JawRef.current) {
        gsap.to(cow1JawRef.current, {
          y: 1.4,
          rotation: 2.5,
          duration: 0.42,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
          transformOrigin: '60% 20%',
        });
      }

      // Natural tail swing
      if (cow1TailRef.current) {
        gsap.to(cow1TailRef.current, {
          rotation: 13,
          duration: 1.35,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
          transformOrigin: '50% 5%',
        });
      }

      // Occasional ear twitch
      if (cow1EarRef.current) {
        const earTl = gsap.timeline({ repeat: -1, repeatDelay: 3.8 });
        earTl
          .to(cow1EarRef.current, { rotation: -12, duration: 0.16, ease: 'power1.out', transformOrigin: '20% 50%' })
          .to(cow1EarRef.current, { rotation: 6, duration: 0.18, ease: 'power1.inOut' })
          .to(cow1EarRef.current, { rotation: 0, duration: 0.22, ease: 'power1.out' });
      }

      // 2. Cow 2 (mid-ground) independent timing
      if (cow2HeadRef.current) {
        const cow2Tl = gsap.timeline({ repeat: -1, delay: 1.1, repeatDelay: 2.0 });
        cow2Tl
          .to(cow2HeadRef.current, { rotation: 14, y: 3, duration: 2.0, ease: 'power1.inOut', transformOrigin: '75% 30%' })
          .to(cow2HeadRef.current, { rotation: 16, duration: 2.2, ease: 'sine.inOut' })
          .to(cow2HeadRef.current, { rotation: 0, y: 0, duration: 2.2, ease: 'power1.inOut' });
      }
      if (cow2TailRef.current) {
        gsap.to(cow2TailRef.current, {
          rotation: -11,
          duration: 1.6,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
          transformOrigin: '50% 5%',
        });
      }

      // 3. Aavin Milk Tanker Truck travelling smoothly along the perspective road
      if (truckGroupRef.current) {
        const truckTl = gsap.timeline({ repeat: -1 });
        truckTl
          .set(truckGroupRef.current, { x: -190, y: 8, scale: 0.88, opacity: 0 })
          .to(truckGroupRef.current, { opacity: 1, duration: 0.9, ease: 'power1.out' })
          .to(
            truckGroupRef.current,
            {
              x: 560,
              y: -10,
              scale: 1.02,
              duration: 13.5,
              ease: 'power1.inOut',
            },
            0,
          )
          .to(truckGroupRef.current, { opacity: 0, duration: 0.9, ease: 'power1.in' }, '-=1.0');
      }

      // Subtle suspension bounce on truck chassis
      if (truckBodyRef.current) {
        gsap.to(truckBodyRef.current, {
          y: -1.3,
          duration: 0.45,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
        });
      }

      // Realistic rotating wheels
      wheelRefs.current.forEach((w) => {
        if (!w) return;
        gsap.to(w, {
          rotation: 360,
          duration: 1.15,
          repeat: -1,
          ease: 'none',
          transformOrigin: '50% 50%',
        });
      });
    }, rootRef);

    return () => ctx.revert();
  }, []);

  const ta = lang === 'ta';
  const badges = ta
    ? [
        { icon: '🥛', label: 'தூய பொருட்கள்' },
        { icon: '🤝', label: 'விவசாயிகள் நலன்' },
        { icon: '💙', label: 'நல்ல ஆரோக்கியம்' },
        { icon: '🌱', label: 'பசுமை நாளை' },
      ]
    : [
        { icon: '🥛', label: 'Pure Products' },
        { icon: '🤝', label: 'Support Farmers' },
        { icon: '💙', label: 'Better Health' },
        { icon: '🌱', label: 'A Greener Tomorrow' },
      ];

  return (
    <div ref={rootRef} className="login-scene" aria-hidden="true">
      {/* Sky & Atmospheric Sunlight */}
      <div className="login-sky-sun" />

      {/* Drifting Clouds */}
      <div className="login-cloud login-cloud-1" />
      <div className="login-cloud login-cloud-2" />
      <div className="login-cloud login-cloud-3" />

      {/* Distant Flying Birds */}
      <svg className="login-birds" viewBox="0 0 240 60" fill="none">
        <path d="M12 22 Q18 15 24 22 Q30 15 36 22" stroke="rgba(255,255,255,0.72)" strokeWidth="2" strokeLinecap="round" />
        <path d="M68 14 Q73 9 78 14 Q83 9 88 14" stroke="rgba(255,255,255,0.62)" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M148 28 Q152 23 156 28 Q160 23 164 28" stroke="rgba(255,255,255,0.55)" strokeWidth="1.5" strokeLinecap="round" />
      </svg>

      {/* Subtle Floating Particles */}
      <div className="login-particles">
        <span className="lp-dot lp-1" />
        <span className="lp-dot lp-2" />
        <span className="lp-dot lp-3" />
        <span className="lp-dot lp-4" />
        <span className="lp-dot lp-5" />
      </div>

      {/* Left Branding & Copy (kept stable and readable above landscape) */}
      <div ref={heroTextRef} className="login-hero-copy">
        <div className="login-brand-lockup">
          <img src={aavinLogo} alt="Aavin" className="login-aavin-logo" />
          <span className="login-tagline">
            {ta ? 'தூய்மை. புத்துணர்ச்சி. ஆரோக்கியம்.' : 'Pure. Fresh. Healthy.'}
          </span>
        </div>

        <h2 className="login-hero-heading">
          {ta ? 'ஆரோக்கியமான நாளைய நோக்கி ஒன்றிணைவோம்' : 'Together for a Healthier Tomorrow'}
        </h2>
        <div className="login-green-swoosh" />
        <p className="login-hero-sub">
          {ta
            ? 'ஆவின் — தமிழ்நாடு முழுவதும் உயிர்களை ஊட்டமளிக்கிறது'
            : 'Aavin – Nourishing Lives Across Tamil Nadu'}
        </p>

        <div className="login-feature-badges">
          {badges.map((b) => (
            <div key={b.label} className="login-feature-item">
              <span className="login-feature-circle">{b.icon}</span>
              <span className="login-feature-label">{b.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Independent Layered Landscape SVG: Distant Temple & Trees, Road & Aavin Tanker, Grass & Grazing Cows */}
      <svg
        className="login-landscape-svg"
        viewBox="0 0 920 340"
        preserveAspectRatio="xMidYMax slice"
      >
        <defs>
          <linearGradient id="ls-hill-far" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#7dd3fc" stopOpacity="0.45" />
            <stop offset="1" stopColor="#38bdf8" stopOpacity="0.15" />
          </linearGradient>
          <linearGradient id="ls-trees" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#22c55e" />
            <stop offset="1" stopColor="#15803d" />
          </linearGradient>
          <linearGradient id="ls-pasture" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#84cc16" />
            <stop offset="0.5" stopColor="#65a30d" />
            <stop offset="1" stopColor="#3f6212" />
          </linearGradient>
          <linearGradient id="ls-road" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#475569" />
            <stop offset="0.5" stopColor="#64748b" />
            <stop offset="1" stopColor="#94a3b8" />
          </linearGradient>
          <linearGradient id="ls-tank" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.5" stopColor="#e2e8f0" />
            <stop offset="1" stopColor="#94a3b8" />
          </linearGradient>
          <linearGradient id="ls-wave-blue" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#38bdf8" />
            <stop offset="0.5" stopColor="#258bd6" />
            <stop offset="1" stopColor="#1b74b5" />
          </linearGradient>
        </defs>

        {/* Distant Temple Gopuram Silhouette (Tamil Nadu heritage) */}
        <g opacity="0.34" fill="#bae6fd" transform="translate(565, 22)">
          <rect x="28" y="88" width="64" height="58" rx="2" />
          <polygon points="32,88 88,88 82,66 38,66" />
          <polygon points="38,66 82,66 76,46 44,46" />
          <polygon points="44,46 76,46 70,28 50,28" />
          <polygon points="50,28 70,28 60,12" />
          <rect x="52" y="114" width="16" height="32" rx="8" fill="#7dd3fc" />
        </g>

        {/* Distant Rolling Horizon */}
        <path d="M0 200 Q240 162 490 192 T920 185 L920 340 L0 340 Z" fill="url(#ls-hill-far)" />

        {/* Swaying Tree Canopy Layer */}
        <g className="login-trees-sway">
          <circle cx="420" cy="184" r="34" fill="url(#ls-trees)" opacity="0.88" />
          <circle cx="458" cy="176" r="42" fill="url(#ls-trees)" opacity="0.94" />
          <circle cx="502" cy="186" r="32" fill="#16a34a" opacity="0.9" />
          <circle cx="540" cy="182" r="28" fill="#22c55e" opacity="0.85" />
          <circle cx="620" cy="188" r="30" fill="#16a34a" opacity="0.86" />
        </g>

        {/* Perspective Road */}
        <polygon points="0,248 920,214 920,242 0,286" fill="url(#ls-road)" opacity="0.92" />
        <line x1="0" y1="266" x2="920" y2="228" stroke="#f8fafc" strokeWidth="2.5" strokeDasharray="18 14" opacity="0.7" />

        {/* Independent Animated Aavin Milk Tanker Truck */}
        <g ref={truckGroupRef}>
          <g ref={truckBodyRef}>
            {/* Shadow */}
            <ellipse cx="95" cy="240" rx="86" ry="6" fill="#0f172a" opacity="0.28" />
            {/* Chassis */}
            <rect x="14" y="218" width="158" height="9" rx="3" fill="#1e293b" />
            {/* Tanker Cylinder */}
            <rect x="10" y="168" width="114" height="50" rx="18" fill="url(#ls-tank)" stroke="#64748b" strokeWidth="1.2" />
            {/* Aavin Blue Brand Badge on Tank */}
            <rect x="44" y="182" width="46" height="20" rx="5" fill="#258bd6" />
            <text x="67" y="196" fill="#ffffff" fontSize="10.5" fontWeight="800" textAnchor="middle" fontFamily="sans-serif">aavin</text>
            {/* Cab */}
            <path d="M128 176 L154 176 Q168 176 172 194 L174 220 L128 220 Z" fill="#f8fafc" stroke="#64748b" strokeWidth="1.2" />
            <path d="M134 182 L154 182 Q162 182 165 195 L134 195 Z" fill="#38bdf8" opacity="0.75" />
            <rect x="128" y="206" width="44" height="5" fill="#258bd6" />
            {/* Wheels (rotated via GSAP) */}
            <g ref={(el) => { wheelRefs.current[0] = el; }} transform="translate(34, 229)">
              <circle r="10" fill="#0f172a" />
              <circle r="5" fill="#cbd5e1" />
              <line x1="-4" y1="0" x2="4" y2="0" stroke="#475569" strokeWidth="1.5" />
              <line x1="0" y1="-4" x2="0" y2="4" stroke="#475569" strokeWidth="1.5" />
            </g>
            <g ref={(el) => { wheelRefs.current[1] = el; }} transform="translate(64, 229)">
              <circle r="10" fill="#0f172a" />
              <circle r="5" fill="#cbd5e1" />
              <line x1="-4" y1="0" x2="4" y2="0" stroke="#475569" strokeWidth="1.5" />
              <line x1="0" y1="-4" x2="0" y2="4" stroke="#475569" strokeWidth="1.5" />
            </g>
            <g ref={(el) => { wheelRefs.current[2] = el; }} transform="translate(152, 229)">
              <circle r="10" fill="#0f172a" />
              <circle r="5" fill="#cbd5e1" />
              <line x1="-4" y1="0" x2="4" y2="0" stroke="#475569" strokeWidth="1.5" />
              <line x1="0" y1="-4" x2="0" y2="4" stroke="#475569" strokeWidth="1.5" />
            </g>
          </g>
        </g>

        {/* Green Pasture Foreground */}
        <path d="M0 246 Q250 226 520 250 T920 242 L920 340 L0 340 Z" fill="url(#ls-pasture)" />

        {/* Mid-ground Grazing Cow 2 */}
        <g transform="translate(275, 208) scale(0.68)">
          <ellipse cx="62" cy="82" rx="44" ry="6" fill="#1a2e05" opacity="0.28" />
          {/* Grounded Legs */}
          <rect x="28" y="50" width="8" height="32" rx="3" fill="#f8fafc" />
          <rect x="44" y="52" width="7" height="28" rx="3" fill="#e2e8f0" />
          <rect x="78" y="50" width="8" height="32" rx="3" fill="#f8fafc" />
          <rect x="92" y="52" width="7" height="28" rx="3" fill="#e2e8f0" />
          {/* Body */}
          <rect x="24" y="20" width="78" height="38" rx="16" fill="#ffffff" />
          <path d="M40 22 Q54 34 46 46 Q32 42 36 22 Z" fill="#1e293b" />
          <path d="M72 24 Q88 30 82 48 Q68 44 72 24 Z" fill="#1e293b" />
          {/* Tail */}
          <g ref={cow2TailRef} transform="translate(24, 28)">
            <path d="M0 0 Q-10 14 -6 28" stroke="#1e293b" strokeWidth="3" strokeLinecap="round" fill="none" />
          </g>
          {/* Articulated Head */}
          <g ref={cow2HeadRef} transform="translate(94, 22)">
            <path d="M0 4 L22 14 L18 28 L-4 20 Z" fill="#ffffff" />
            <circle cx="14" cy="17" r="2" fill="#0f172a" />
          </g>
        </g>

        {/* Foreground Grazing Cow 1 (Articulated Head, Jaw, Ear, Tail; Grounded Body & Feet) */}
        <g transform="translate(65, 198)">
          <ellipse cx="76" cy="96" rx="58" ry="8" fill="#1a2e05" opacity="0.32" />
          {/* Grounded Feet & Legs */}
          <rect x="34" y="56" width="10" height="40" rx="4" fill="#ffffff" />
          <rect x="52" y="58" width="9" height="36" rx="4" fill="#e2e8f0" />
          <rect x="98" y="56" width="10" height="40" rx="4" fill="#ffffff" />
          <rect x="114" y="58" width="9" height="36" rx="4" fill="#e2e8f0" />
          {/* Udder */}
          <ellipse cx="64" cy="64" rx="14" ry="8" fill="#fbcfe8" />
          {/* Stable Body */}
          <rect x="28" y="22" width="98" height="44" rx="20" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />
          <path d="M46 23 Q64 38 54 56 Q38 50 42 23 Z" fill="#1e293b" />
          <path d="M84 23 Q106 32 98 54 Q80 48 84 23 Z" fill="#1e293b" />
          {/* Swinging Tail */}
          <g ref={cow1TailRef} transform="translate(28, 30)">
            <path d="M0 0 Q-12 18 -6 36" stroke="#1e293b" strokeWidth="3.5" strokeLinecap="round" fill="none" />
            <ellipse cx="-6" cy="38" rx="4" ry="6" fill="#1e293b" />
          </g>
          {/* Articulated Head & Neck */}
          <g ref={cow1HeadRef} transform="translate(116, 24)">
            <path d="M-8 6 L18 14 L26 32 L4 34 L-12 22 Z" fill="#ffffff" />
            <path d="M4 10 L18 14 L14 24 L2 20 Z" fill="#1e293b" />
            {/* Ear */}
            <g ref={cow1EarRef} transform="translate(2, 8)">
              <ellipse cx="-4" cy="-2" rx="7" ry="3.5" fill="#1e293b" />
            </g>
            {/* Eye */}
            <circle cx="14" cy="18" r="2.2" fill="#0f172a" />
            {/* Subtle Chewing Jaw */}
            <g ref={cow1JawRef} transform="translate(12, 26)">
              <ellipse cx="8" cy="4" rx="8" ry="5" fill="#f9a8d4" />
            </g>
          </g>
        </g>

        {/* Swaying Grass Blades Foreground Layer */}
        <g className="login-grass-sway-1" stroke="#4d7c0f" strokeWidth="2.4" strokeLinecap="round">
          <path d="M24 310 Q20 292 26 280" fill="none" />
          <path d="M32 312 Q36 294 31 282" fill="none" />
          <path d="M135 304 Q130 288 137 276" fill="none" />
          <path d="M144 306 Q149 289 143 278" fill="none" />
          <path d="M250 302 Q245 286 252 275" fill="none" />
        </g>
        <g className="login-grass-sway-2" stroke="#65a30d" strokeWidth="2.2" strokeLinecap="round">
          <path d="M84 312 Q89 294 82 282" fill="none" />
          <path d="M210 308 Q204 292 212 280" fill="none" />
          <path d="M340 298 Q346 282 339 272" fill="none" />
          <path d="M430 304 Q425 288 432 277" fill="none" />
        </g>

        {/* Flowing Blue Milk Wave Ribbon along the bottom */}
        <path
          className="login-wave-1"
          d="M0 296 Q180 264 380 298 T760 288 T920 278 L920 340 L0 340 Z"
          fill="url(#ls-wave-blue)"
          opacity="0.92"
        />
        <path
          className="login-wave-2"
          d="M0 314 Q220 290 460 316 T920 304 L920 340 L0 340 Z"
          fill="#ffffff"
          opacity="0.94"
        />
      </svg>

      {/* Bottom Trust Badges */}
      <div className="login-trust-strip">
        <span>{ta ? '24/7 ஆதரவு' : '24/7 Support'}</span>
        <span>•</span>
        <span>{ta ? 'பாதுகாப்பு & நம்பகத்தன்மை' : 'Secure & Reliable'}</span>
        <span>•</span>
        <span>{ta ? 'மக்கள் சேவையில்' : 'Serving the People'}</span>
      </div>
    </div>
  );
}
