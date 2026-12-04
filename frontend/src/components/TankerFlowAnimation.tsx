import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from '../context/LanguageContext';

const STAGES_EN = [
  'Security Gate Inward Entry',
  'Gross Weighment',
  'QC Sampling & Testing',
  'Milk Unloading / Reception',
  'Tare Weighment & Net Weight Calculation',
  'CIP - Cleaning In Place',
  'Security Gate Outward',
] as const;

const STAGES_TA = [
  'பாதுகாப்பு வாயில் உள்நுழைவு',
  'எடை மேடை - முழு எடை',
  'தரக்கட்டுப்பாட்டுப் பரிசோதனை',
  'பால் இறக்குதல்',
  'காலி எடை & நிகர எடை கணக்கீடு',
  'டேங்கர் சுத்தம் செய்தல்',
  'வெளியேறுதல்',
] as const;

const PHASE_LABELS_EN = [
  'Tanker entering',
  'Gross weighment',
  'QC sampling & testing',
  'Unloading to silo',
  'Tare & net calculation',
  'CIP cleaning',
  'Cleared & exiting',
] as const;

const PHASE_LABELS_TA = [
  'டேங்கர் நுழைகிறது',
  'முழு எடை அளவீடு',
  'தரக்கட்டுப்பாட்டுப் பரிசோதனை',
  'சிலோவுக்கு பால் இறக்குதல்',
  'காலி & நிகர எடை கணக்கீடு',
  'டேங்கர் சுத்தம் செய்தல்',
  'அனுமதி & வெளியேறுதல்',
] as const;

function wavePath(y: number, amp: number, phase: number, x0: number, width: number, bottom: number) {
  let d = `M${x0} ${y}`;
  for (let x = 0; x <= width; x += 8) {
    d += ` L${x0 + x} ${y + Math.sin(x / 22 + phase) * amp}`;
  }
  return `${d} L${x0 + width} ${bottom} L${x0} ${bottom} Z`;
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInCubic = (t: number) => t * t * t;
const easeInOutQuad = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

/**
 * Reusable zero-dependency SVG animation illustrating the 7-stage Aavin milk tanker plant sequence.
 * Styled strictly with Aavin's existing CSS palette tokens.
 */
export function TankerFlowAnimation({ className = '' }: { className?: string }) {
  const { lang } = useTranslation();
  const uid = useId().replace(/:/g, '');
  const stageNames = lang === 'ta' ? STAGES_TA : STAGES_EN;
  const phaseNames = lang === 'ta' ? PHASE_LABELS_TA : PHASE_LABELS_EN;

  const [activeStage, setActiveStage] = useState(0);
  const [phaseText, setPhaseText] = useState<string>(phaseNames[0]);
  const [cleared, setCleared] = useState(false);

  const truckRef = useRef<SVGGElement>(null);
  const bridgeRef = useRef<SVGRectElement>(null);
  const gateRef = useRef<SVGRectElement>(null);
  const fillRef = useRef<SVGRectElement>(null);
  const waveRef = useRef<SVGPathElement>(null);
  const scanRef = useRef<SVGRectElement>(null);
  const siloFillRef = useRef<SVGRectElement>(null);
  const siloWaveRef = useRef<SVGPathElement>(null);
  const siloPctRef = useRef<SVGTextElement>(null);
  const hoseRef = useRef<SVGPathElement>(null);
  const hoseLineRef = useRef<SVGPathElement>(null);
  const flowMeterRef = useRef<SVGGElement>(null);
  const flowTxtRef = useRef<SVGTextElement>(null);
  const sprayRef = useRef<SVGGElement>(null);
  const ringCipRef = useRef<SVGCircleElement>(null);
  const qcDotRefs = useRef<(SVGCircleElement | null)[]>([]);
  const qcLabelsRef = useRef<SVGGElement>(null);
  const pumpLedRef = useRef<SVGCircleElement>(null);
  const dashRef = useRef<SVGLineElement>(null);
  const spinRefs = useRef<(SVGGElement | null)[]>([]);
  const particleRefs = useRef<(SVGCircleElement | null)[]>([]);
  const weightRef = useRef<HTMLElement>(null);
  const netBoxRef = useRef<HTMLDivElement>(null);
  const stampRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setActiveStage(6);
      setPhaseText(phaseNames[6]);
      setCleared(true);
      return;
    }

    // Total loop duration in seconds: 19.0s
    const TOTAL = 19.0;
    let raf = 0;
    let wheelAngle = 0;
    let dashOffset = 0;
    let cipAngle = 0;
    let lastTs = performance.now();
    let prevStage = -1;
    let prevCleared = false;
    const startTs = lastTs;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const elapsed = (now - startTs) / 1000;
      const t = elapsed % TOTAL;

      // Determine active stage & sub-progress
      let stage = 0;
      let truckX = 160;
      let moving = false;
      let flowing = false;
      let tankY = 124;
      let siloH = 0;
      let siloP = 0;
      let grossVal = 0;
      let showNet = false;
      let scanOpacity = 0;
      let scanY = 0;
      let qcCount = 0;
      let qcLabOpacity = 0;
      let flowRate = 0;
      let sprayOpacity = 0;
      let gateAngle = 0;
      let isCleared = false;
      let bridgeScaleY = 1;

      if (t < 2.6) {
        // 0: Arrive
        stage = 0;
        const p = easeOutCubic(t / 2.6);
        truckX = 900 + (160 - 900) * p;
        moving = t < 2.45;
      } else if (t < 4.8) {
        // 1: Gross Weighment
        stage = 1;
        const lt = t - 2.6;
        if (lt < 0.7) {
          const bp = lt / 0.7;
          bridgeScaleY = 1 - 0.45 * Math.sin(bp * Math.PI);
        }
        grossVal = 4820 * easeOutCubic(Math.min(1, lt / 1.8));
      } else if (t < 7.2) {
        // 2: QC Sampling & Testing
        stage = 2;
        grossVal = 4820;
        const lt = t - 4.8;
        if (lt < 1.2) {
          scanOpacity = 1;
          scanY = 110 * easeInOutQuad(lt / 1.2);
        }
        qcCount = lt > 1.1 ? (lt > 1.35 ? (lt > 1.6 ? 3 : 2) : 1) : 0;
        qcLabOpacity = Math.min(1, Math.max(0, (lt - 1.65) / 0.4));
      } else if (t < 11.2) {
        // 3: Milk Unloading / Reception
        stage = 3;
        grossVal = 4820;
        qcCount = 3;
        qcLabOpacity = 1;
        const lt = t - 7.2;
        flowing = lt < 3.6;
        flowRate = lt < 0.7 ? 1250 * easeOutCubic(lt / 0.7) : lt > 3.1 ? 1250 * Math.max(0, 1 - (lt - 3.1) / 0.5) : 1250;
        const dp = Math.min(1, Math.max(0, (lt - 0.2) / 3.2));
        tankY = 124 + (212 - 124) * dp;
        siloH = 140 * dp;
        siloP = 84 * dp;
      } else if (t < 13.4) {
        // 4: Tare Weighment & Net Weight
        stage = 4;
        qcCount = 3;
        qcLabOpacity = 1;
        tankY = 212;
        siloH = 140;
        siloP = 84;
        const lt = t - 11.2;
        const tp = easeInOutQuad(Math.min(1, lt / 1.4));
        grossVal = 4820 + (1930 - 4820) * tp;
        showNet = lt > 1.2;
      } else if (t < 15.4) {
        // 5: CIP - Cleaning In Place
        stage = 5;
        qcCount = 3;
        qcLabOpacity = 1;
        tankY = 212;
        siloH = 140;
        siloP = 84;
        grossVal = 1930;
        showNet = true;
        const lt = t - 13.4;
        sprayOpacity = lt < 1.7 ? 0.55 + 0.45 * Math.abs(Math.sin(lt * 8)) : Math.max(0, 1 - (lt - 1.7) / 0.3);
        cipAngle = (cipAngle + dt * 300) % 360;
      } else {
        // 6: Security Gate Outward
        stage = 6;
        qcCount = 3;
        qcLabOpacity = 1;
        tankY = 212;
        siloH = 140;
        siloP = 84;
        grossVal = 1930;
        showNet = true;
        const lt = t - 15.4;
        gateAngle = -72 * easeInOutQuad(Math.min(1, lt / 0.7));
        if (lt >= 0.4 && lt < 3.0) {
          moving = true;
          const ep = easeInCubic((lt - 0.4) / 2.6);
          truckX = 160 + (-460 - 160) * ep;
        } else if (lt >= 3.0) {
          truckX = -460;
          isCleared = lt < 3.4;
        }
      }

      if (stage !== prevStage) {
        prevStage = stage;
        setActiveStage(stage);
        setPhaseText(phaseNames[stage]);
      }
      if (isCleared !== prevCleared) {
        prevCleared = isCleared;
        setCleared(isCleared);
      }

      if (moving) {
        wheelAngle = (wheelAngle + dt * 520) % 360;
        dashOffset = (dashOffset - dt * 48) % 38;
      }

      // Apply DOM transforms
      if (truckRef.current) truckRef.current.setAttribute('transform', `translate(${truckX.toFixed(1)}, 0)`);
      if (bridgeRef.current) {
        bridgeRef.current.setAttribute('transform', `translate(0, ${(252 * (1 - bridgeScaleY)).toFixed(2)}) scale(1, ${bridgeScaleY.toFixed(3)})`);
      }
      if (gateRef.current) gateRef.current.setAttribute('transform', `rotate(${gateAngle.toFixed(1)} 61 229)`);
      if (dashRef.current) dashRef.current.setAttribute('stroke-dashoffset', dashOffset.toFixed(1));

      spinRefs.current.forEach((el) => {
        if (el) el.setAttribute('transform', `rotate(${wheelAngle.toFixed(1)})`);
      });

      if (fillRef.current) fillRef.current.setAttribute('y', tankY.toFixed(1));
      if (waveRef.current) waveRef.current.setAttribute('d', wavePath(tankY, 3.2, elapsed * 2.4, 110, 340, 240));

      const siloY = 236 - siloH;
      if (siloFillRef.current) {
        siloFillRef.current.setAttribute('y', siloY.toFixed(1));
        siloFillRef.current.setAttribute('height', siloH.toFixed(1));
      }
      if (siloWaveRef.current) {
        siloWaveRef.current.setAttribute('d', siloH > 1 ? wavePath(siloY, 2.8, elapsed * 2.0, 696, 88, 240) : '');
      }
      if (siloPctRef.current) siloPctRef.current.textContent = `${Math.round(siloP)}%`;

      if (scanRef.current) {
        scanRef.current.setAttribute('opacity', String(scanOpacity));
        scanRef.current.setAttribute('transform', `translate(0, ${scanY.toFixed(1)})`);
      }

      qcDotRefs.current.forEach((dot, idx) => {
        if (dot) dot.setAttribute('transform', `scale(${idx < qcCount ? 1 : 0})`);
      });
      if (qcLabelsRef.current) qcLabelsRef.current.setAttribute('opacity', String(qcLabOpacity));

      const hoseOpacity = flowing ? '1' : '0';
      if (hoseRef.current) hoseRef.current.setAttribute('opacity', hoseOpacity);
      if (hoseLineRef.current) hoseLineRef.current.setAttribute('opacity', hoseOpacity);
      if (flowMeterRef.current) flowMeterRef.current.setAttribute('opacity', hoseOpacity);
      if (flowTxtRef.current) flowTxtRef.current.textContent = `${Math.round(flowRate).toLocaleString('en-IN')} L/min`;

      if (hoseRef.current) {
        const len = hoseRef.current.getTotalLength();
        particleRefs.current.forEach((p, idx) => {
          if (!p) return;
          if (!flowing) {
            p.setAttribute('opacity', '0');
            return;
          }
          const frac = (elapsed * 0.6 + idx / 12) % 1;
          const pt = hoseRef.current!.getPointAtLength(frac * len);
          p.setAttribute('cx', pt.x.toFixed(1));
          p.setAttribute('cy', pt.y.toFixed(1));
          p.setAttribute('opacity', '1');
        });
      }

      if (pumpLedRef.current) {
        pumpLedRef.current.setAttribute('fill', flowing ? (Math.sin(elapsed * 10) > 0 ? '#16a34a' : '#86efac') : '#94a3b8');
      }

      if (sprayRef.current) sprayRef.current.setAttribute('opacity', sprayOpacity.toFixed(2));
      if (ringCipRef.current) ringCipRef.current.setAttribute('transform', `rotate(${cipAngle.toFixed(1)} 260 88)`);

      if (weightRef.current) weightRef.current.textContent = Math.round(grossVal).toLocaleString('en-IN');
      if (netBoxRef.current) {
        netBoxRef.current.style.opacity = showNet ? '1' : '0';
        netBoxRef.current.style.transform = showNet ? 'translateY(0)' : 'translateY(6px)';
      }
      if (stampRef.current) {
        stampRef.current.style.opacity = isCleared ? '1' : '0';
        stampRef.current.style.transform = isCleared ? 'scale(1)' : 'scale(0.8)';
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phaseNames]);

  return (
    <section className={`card card-body motion-item ${className}`.trim()} style={{ marginBottom: '1.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text)' }}>
            {lang === 'ta' ? 'பால் டேங்கர் செயல்பாடு' : 'Live Plant Tanker Sequence'}
          </h2>
          <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            {lang === 'ta' ? 'வாயில் நுழைவு முதல் வெளியேறும் வரை' : 'Live plant sequence, from gate inward to clearance'}
          </p>
        </div>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontSize: '0.8rem',
            fontWeight: 600,
            color: 'var(--primary-dark)',
            background: 'var(--primary-light)',
            border: '1px solid rgba(37, 139, 214, 0.28)',
            padding: '6px 14px',
            borderRadius: 999,
          }}
        >
          <span className="tanker-flow-phase-dot" />
          <span>{phaseText}</span>
        </div>
      </div>

      <div
        style={{
          position: 'relative',
          border: '1px solid var(--border)',
          borderRadius: 14,
          background: 'var(--bg)',
          overflow: 'hidden',
        }}
      >
        <svg viewBox="0 0 880 300" style={{ display: 'block', width: '100%', height: 'auto' }} role="img" aria-label="Milk tanker plant sequence animation">
          <defs>
            <pattern id={`${uid}-dots`} width="22" height="22" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="1" r="1" fill="#cbd5e1" opacity="0.5" />
            </pattern>
            <linearGradient id={`${uid}-steel`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.35" stopColor="#e2e8ee" />
              <stop offset="0.7" stopColor="#b4c0ca" />
              <stop offset="1" stopColor="#8795a1" />
            </linearGradient>
            <linearGradient id={`${uid}-cab`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#258bd6" />
              <stop offset="1" stopColor="#1b74b5" />
            </linearGradient>
            <linearGradient id={`${uid}-glass`} x1="0" x2="1" y1="0" y2="1">
              <stop offset="0" stopColor="#e8f4fc" />
              <stop offset="1" stopColor="#7dd3fc" />
            </linearGradient>
            <linearGradient id={`${uid}-milk`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="1" stopColor="#efe8d8" />
            </linearGradient>
            <linearGradient id={`${uid}-scan`} x1="0" x2="1">
              <stop offset="0" stopColor="#258bd6" stopOpacity="0" />
              <stop offset="0.5" stopColor="#258bd6" />
              <stop offset="1" stopColor="#258bd6" stopOpacity="0" />
            </linearGradient>
            <clipPath id={`${uid}-tankClip`}>
              <path d="M130 110 H410 Q440 110 440 165 Q440 220 410 220 H130 Q115 220 115 165 Q115 110 130 110 Z" />
            </clipPath>
            <clipPath id={`${uid}-siloClip`}>
              <rect x="696" y="70" width="88" height="166" />
            </clipPath>
          </defs>

          <rect width="880" height="300" fill={`url(#${uid}-dots)`} />
          <line x1="0" x2="880" y1="250" y2="250" stroke="#cbd5e1" strokeWidth="2" />
          <line ref={dashRef} x1="0" x2="880" y1="262" y2="262" stroke="#94a3b8" strokeWidth="2.5" strokeDasharray="22 16" />

          {/* Weighbridge */}
          <rect ref={bridgeRef} x="160" y="246" width="300" height="6" rx="3" fill="#475569" />

          {/* Gate */}
          <rect x="54" y="150" width="7" height="100" fill="#334155" />
          <rect ref={gateRef} x="61" y="226" width="92" height="6" rx="3" fill="#f59e0b" />

          {/* Silo */}
          <g>
            <line x1="706" y1="236" x2="700" y2="250" stroke="#64748b" strokeWidth="4" />
            <line x1="774" y1="236" x2="780" y2="250" stroke="#64748b" strokeWidth="4" />
            <path d="M696 232 L784 232 L760 252 L720 252 Z" fill={`url(#${uid}-steel)`} stroke="#8795a1" strokeWidth="1.2" />
            <rect x="690" y="70" width="100" height="166" rx="4" fill={`url(#${uid}-steel)`} stroke="#8795a1" strokeWidth="1.2" />
            <path d="M690 74 Q740 40 790 74 Z" fill={`url(#${uid}-steel)`} stroke="#8795a1" strokeWidth="1.2" />
            <g clipPath={`url(#${uid}-siloClip)`}>
              <rect ref={siloFillRef} x="696" y="236" width="88" height="0" fill={`url(#${uid}-milk)`} />
              <path ref={siloWaveRef} fill="#ffffff" />
            </g>
            <line x1="690" y1="120" x2="790" y2="120" stroke="#8795a1" strokeOpacity="0.6" />
            <line x1="690" y1="186" x2="790" y2="186" stroke="#8795a1" strokeOpacity="0.6" />
            <line x1="786" y1="90" x2="786" y2="236" stroke="#64748b" strokeWidth="2" />
            <line x1="794" y1="90" x2="794" y2="236" stroke="#64748b" strokeWidth="2" />
            <g stroke="#64748b" strokeWidth="1.5">
              {[110, 130, 150, 170, 190, 210].map((y) => (
                <line key={y} x1="786" y1={y} x2="794" y2={y} />
              ))}
            </g>
            <rect x="706" y="130" width="68" height="34" rx="8" fill="#0f172a" opacity="0.82" />
            <text ref={siloPctRef} x="740" y="152" textAnchor="middle" fontSize="16" fontWeight="700" fill="#fff">
              0%
            </text>
          </g>
          <text x="740" y="276" textAnchor="middle" fontSize="12" fontWeight="600" fill="#64748b" letterSpacing="1.5">
            SILO 2
          </text>

          {/* Hose, particles, flow meter */}
          <path ref={hoseRef} d="M600 200 C 640 200 650 226 690 226" fill="none" stroke="#94a3b8" strokeWidth="6" strokeLinecap="round" opacity="0" />
          <path ref={hoseLineRef} d="M600 200 C 640 200 650 226 690 226" fill="none" stroke="#e2e8f0" strokeWidth="2" strokeDasharray="4 4" opacity="0" />
          <g>
            {Array.from({ length: 12 }).map((_, i) => (
              <circle
                key={i}
                ref={(el) => { particleRefs.current[i] = el; }}
                r={2.6 + (i % 3) * 0.7}
                fill="#fffdf6"
                stroke="#cbd5e1"
                strokeWidth="0.8"
                opacity="0"
              />
            ))}
          </g>
          <g ref={flowMeterRef} opacity="0">
            <rect x="612" y="150" width="84" height="26" rx="8" fill="#fff" stroke="#e2e8f0" />
            <text ref={flowTxtRef} x="654" y="167" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a">
              0 L/min
            </text>
          </g>

          {/* Truck */}
          <g ref={truckRef} transform="translate(160, 0)">
            <ellipse cx="230" cy="252" rx="250" ry="6" fill="#0f172a" opacity="0.08" />
            <rect x="92" y="78" width="7" height="34" rx="3" fill="#475569" />
            <rect x="0" y="216" width="446" height="11" rx="3" fill="#1e293b" />
            <rect x="-4" y="196" width="12" height="22" rx="3" fill="#334155" />
            <rect x="-4" y="148" width="6" height="12" rx="2" fill="#fde68a" />

            <path d="M6 150 Q6 120 26 116 L58 110 Q84 108 98 128 L104 216 L6 216 Z" fill={`url(#${uid}-cab)`} />
            <path d="M16 136 Q18 122 34 121 L58 118 Q74 118 84 136 L84 150 L16 150 Z" fill={`url(#${uid}-glass)`} />
            <path d="M22 130 L44 127" stroke="#ffffff" strokeWidth="2" opacity="0.6" strokeLinecap="round" />
            <path d="M70 150 L70 168" stroke="#0b2a6b" strokeWidth="2" opacity="0.6" />
            <rect x="46" y="182" width="16" height="3" rx="1.5" fill="#0b2a6b" opacity="0.6" />
            <rect x="6" y="200" width="98" height="16" fill="#1b74b5" opacity="0.25" />

            <path d="M130 110 H410 Q440 110 440 165 Q440 220 410 220 H130 Q115 220 115 165 Q115 110 130 110 Z" fill={`url(#${uid}-steel)`} stroke="#8795a1" strokeWidth="1.2" />
            <g clipPath={`url(#${uid}-tankClip)`}>
              <rect x="110" y="106" width="340" height="120" fill="#0f172a" opacity="0.05" />
              <rect ref={fillRef} x="110" y="124" width="340" height="100" fill={`url(#${uid}-milk)`} />
              <path ref={waveRef} fill="#ffffff" />
              <rect ref={scanRef} x="110" y="104" width="340" height="6" fill={`url(#${uid}-scan)`} opacity="0" />
            </g>
            <path d="M140 124 Q280 116 420 124" stroke="#ffffff" strokeWidth="3" fill="none" opacity="0.7" strokeLinecap="round" />
            <line x1="180" y1="112" x2="180" y2="218" stroke="#8795a1" strokeWidth="2" opacity="0.5" />
            <line x1="350" y1="112" x2="350" y2="218" stroke="#8795a1" strokeWidth="2" opacity="0.5" />

            <ellipse cx="260" cy="108" rx="20" ry="6" fill="#e2e8f0" stroke="#8795a1" />
            <rect x="246" y="92" width="28" height="16" rx="4" fill="#cbd5e1" stroke="#8795a1" />
            <rect x="392" y="162" width="36" height="46" rx="5" fill="#334155" />
            <circle cx="410" cy="176" r="4" fill="#f59e0b" />
            <circle ref={pumpLedRef} cx="410" cy="194" r="4" fill="#94a3b8" />
            <rect x="402" y="202" width="16" height="4" rx="2" fill="#94a3b8" />

            {/* CIP Spray */}
            <g ref={sprayRef} opacity="0">
              <path d="M260 92 L222 34" stroke="#258bd6" strokeWidth="3" strokeLinecap="round" fill="none" />
              <path d="M260 92 L260 22" stroke="#258bd6" strokeWidth="3" strokeLinecap="round" fill="none" />
              <path d="M260 92 L298 34" stroke="#258bd6" strokeWidth="3" strokeLinecap="round" fill="none" />
              <circle cx="260" cy="88" r="6" fill="#7dd3fc" />
              <circle ref={ringCipRef} cx="260" cy="88" r="13" fill="none" stroke="#258bd6" strokeWidth="2" strokeDasharray="6 6" />
            </g>

            {/* QC Badges */}
            {[200, 260, 320].map((cx, idx) => (
              <g key={cx} transform={`translate(${cx} 66)`}>
                <g ref={(el) => { qcDotRefs.current[idx] = el as unknown as SVGCircleElement | null; }} transform="scale(0)">
                  <circle r="12" fill="#16a34a" />
                  <path d="M-5 0 L-1.5 4 L5 -4" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </g>
              </g>
            ))}
            <g ref={qcLabelsRef} opacity="0" fontSize="10.5" fontWeight="700" fill="#0f172a" textAnchor="middle">
              <text x="200" y="40">Fat 3.9%</text>
              <text x="260" y="40">SNF 8.6</text>
              <text x="320" y="40">4.1°C</text>
            </g>

            <path d="M18 216 Q38 196 60 216" fill="#0f172a" />
            <path d="M168 216 Q190 194 212 216" fill="#0f172a" />
            <path d="M356 216 Q380 194 404 216" fill="#0f172a" />
            <path d="M392 216 Q412 194 432 216" fill="#0f172a" />

            {[38, 190, 372, 408].map((wx, idx) => (
              <g key={wx} transform={`translate(${wx} 232)`}>
                <circle r="18" fill="#111827" />
                <g ref={(el) => { spinRefs.current[idx] = el; }}>
                  <circle r="10" fill="#cbd5e1" />
                  <g stroke="#94a3b8" strokeWidth="2.5">
                    <line x1="-8" y1="0" x2="8" y2="0" />
                    <line x1="0" y1="-8" x2="0" y2="8" />
                  </g>
                </g>
              </g>
            ))}
          </g>
        </svg>

        {/* Readout */}
        <div style={{ position: 'absolute', left: 14, top: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 10, padding: '6px 12px', minWidth: 112, boxShadow: '0 2px 8px rgba(15,23,42,0.05)' }}>
            <small style={{ display: 'block', fontSize: 10, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
              Gross weight
            </small>
            <b ref={weightRef} style={{ fontSize: 18, color: 'var(--warning)', fontVariantNumeric: 'tabular-nums' }}>
              0
            </b>
          </div>
          <div
            ref={netBoxRef}
            style={{
              background: '#fff',
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: '6px 12px',
              minWidth: 112,
              boxShadow: '0 2px 8px rgba(15,23,42,0.05)',
              opacity: 0,
              transition: 'opacity 280ms ease, transform 280ms ease',
            }}
          >
            <small style={{ display: 'block', fontSize: 10, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
              Net milk
            </small>
            <b style={{ fontSize: 18, color: 'var(--primary)', fontVariantNumeric: 'tabular-nums' }}>2,890</b>
          </div>
        </div>

        <div
          ref={stampRef}
          style={{
            position: 'absolute',
            right: 14,
            top: 12,
            background: 'var(--success)',
            color: '#fff',
            fontWeight: 800,
            fontSize: 13,
            letterSpacing: '0.12em',
            padding: '7px 14px',
            borderRadius: 999,
            boxShadow: '0 6px 18px rgba(22, 163, 74, 0.28)',
            opacity: cleared ? 1 : 0,
            transition: 'opacity 260ms ease, transform 260ms ease',
            pointerEvents: 'none',
          }}
        >
          ✓ CLEARED
        </div>
      </div>

      {/* 7-stage strip */}
      <div
        style={{
          marginTop: 12,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))',
          gap: 8,
        }}
      >
        {stageNames.map((name, i) => {
          const isOn = i === activeStage && !cleared;
          const isDone = i < activeStage || cleared;
          return (
            <div
              key={name}
              style={{
                background: '#fff',
                border: `1px solid ${isOn ? 'var(--primary)' : isDone ? '#bbf7d0' : 'var(--border)'}`,
                borderRadius: 10,
                padding: '9px 6px',
                textAlign: 'center',
                boxShadow: isOn ? '0 4px 14px rgba(37, 139, 214, 0.14)' : undefined,
                transition: 'border-color 250ms ease, box-shadow 250ms ease',
              }}
            >
              <div
                style={{
                  display: 'inline-grid',
                  placeItems: 'center',
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  background: isOn ? 'var(--primary)' : isDone ? '#dcfce7' : '#f1f5f9',
                  color: isOn ? '#fff' : isDone ? '#15803d' : 'var(--text-muted)',
                  fontSize: 11,
                  fontWeight: 700,
                  transition: 'all 250ms ease',
                }}
              >
                {String(i + 1).padStart(2, '0')}
              </div>
              <span
                style={{
                  display: 'block',
                  marginTop: 6,
                  fontSize: 11,
                  fontWeight: 600,
                  color: isOn ? 'var(--text)' : 'var(--text-muted)',
                  lineHeight: 1.25,
                }}
              >
                {name}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
