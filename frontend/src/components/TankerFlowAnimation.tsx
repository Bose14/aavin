import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../context/LanguageContext';
import type { StageChipData } from './StagePipeline';

export interface TankerFlowAnimationProps {
  chips?: Record<string, StageChipData>;
  selectedStage?: string;
  onSelectStage?: (stageKey: string) => void;
  records?: ReadonlyArray<Record<string, any>>;
  inPlantCount?: number;
  waitingTooLongCount?: number;
  qcRejectedCount?: number;
  totalTankersCount?: number;
  teamUserCounts?: Record<string, number>;
  className?: string;
}

interface StageSpec {
  key: string;
  en: string;
  ta: string;
  team: 'GATE' | 'QC' | 'UNLOADING';
  teamLabel: string;
  tankY: number;
  siloFloor: number;
  stepsEn: readonly [string, string, string];
  stepsTa: readonly [string, string, string];
}

const STAGES: readonly StageSpec[] = [
  {
    key: 'vehicle_entered',
    en: 'Security Gate Inward Entry',
    ta: 'பாதுகாப்பு வாயில் உள்நுழைவு',
    team: 'GATE',
    teamLabel: 'Gate',
    tankY: 136,
    siloFloor: 25,
    stepsEn: ['✓ DC Note & Seals Verified', '● Boom Barrier Open', '○ Move to Weighbridge'],
    stepsTa: ['✓ DC & சீல் சரிபார்க்கப்பட்டது', '● வாயில் திறந்துள்ளது', '○ எடை மேடைக்கு செல்லவும்'],
  },
  {
    key: 'gross_done',
    en: 'Gross Weighment',
    ta: 'எடை மேடை - முழு எடை',
    team: 'GATE',
    teamLabel: 'Gate',
    tankY: 136,
    siloFloor: 35,
    stepsEn: ['✓ Vehicle on Weighbridge Deck', '● Gross Weight Captured', '○ Forward to QC Lab'],
    stepsTa: ['✓ எடை மேடையில் வாகனம்', '● முழு எடை பதிவு', '○ QC ஆய்வகத்திற்கு அனுப்பவும்'],
  },
  {
    key: 'qc_done',
    en: 'QC Sampling & Testing',
    ta: 'தரக்கட்டுப்பாட்டுப் பரிசோதனை',
    team: 'QC',
    teamLabel: 'QC',
    tankY: 136,
    siloFloor: 48,
    stepsEn: ['✓ FC / MC / BC Sampled', '● Fat, SNF & Temp Tested', '○ Approved for Unloading'],
    stepsTa: ['✓ FC / MC / BC மாதிரி', '● கொழுப்பு & SNF சோதனை', '○ இறக்க அனுமதி'],
  },
  {
    key: 'unloaded',
    en: 'Milk Unloading / Reception',
    ta: 'பால் இறக்குதல்',
    team: 'UNLOADING',
    teamLabel: 'Unloading',
    tankY: 190,
    siloFloor: 74,
    stepsEn: ['✓ Hose Coupled to Pump', '● Pumping to Silo (1,250 L/min)', '○ Tank Draining'],
    stepsTa: ['✓ குழாய் இணைக்கப்பட்டது', '● சிலோவுக்கு பால் இறக்குதல்', '○ டேங்கர் காலியாகிறது'],
  },
  {
    key: 'tare_done',
    en: 'Tare Weighment & Net Weight',
    ta: 'காலி எடை & நிகர எடை கணக்கீடு',
    team: 'GATE',
    teamLabel: 'Gate',
    tankY: 222,
    siloFloor: 82,
    stepsEn: ['✓ Empty Tanker on Deck', '● Tare Weight Recorded', '✓ Net Milk Calculated'],
    stepsTa: ['✓ காலி டேங்கர் எடை மேடையில்', '● காலி எடை பதிவு', '✓ நிகர பால் கணக்கிடப்பட்டது'],
  },
  {
    key: 'cip_done',
    en: 'CIP - Cleaning In Place',
    ta: 'டேங்கர் சுத்தம் செய்தல்',
    team: 'QC',
    teamLabel: 'QC',
    tankY: 222,
    siloFloor: 86,
    stepsEn: ['✓ Spray Balls Active (FC/MC/BC)', '● Hot Water & Acid Rinse', '○ Ready for GATE PASS'],
    stepsTa: ['✓ ஸ்ப்ரே ஜெட் செயல்பாடு', '● சுடுநீர் & அமில சுத்தம்', '○ வாயில் அனுமதிக்கு தயார்'],
  },
  {
    key: 'exited',
    en: 'Security Gate Outward',
    ta: 'வெளியேறுதல்',
    team: 'GATE',
    teamLabel: 'Gate',
    tankY: 222,
    siloFloor: 94,
    stepsEn: ['✓ CIP Verified', '✓ GATE PASS Issued', '✓ Cleared & Exited'],
    stepsTa: ['✓ CIP சரிபார்க்கப்பட்டது', '✓ வாயில் அனுமதி வழங்கப்பட்டது', '✓ வெளியேறியது'],
  },
];

function wavePath(y: number, amp: number, phase: number, x0: number, width: number, bottom: number) {
  let d = `M${x0} ${y}`;
  for (let x = 0; x <= width; x += 8) {
    d += ` L${x0 + x} ${y + Math.sin(x / 22 + phase) * amp}`;
  }
  return `${d} L${x0 + width} ${bottom} L${x0} ${bottom} Z`;
}

function numField(r: Record<string, any>, ...keys: string[]): number {
  for (const k of keys) {
    const v = Number(r?.[k]);
    if (Number.isFinite(v) && v > 0) return v;
  }
  return 0;
}

/**
 * Common interactive, responsive 7-stage plant tanker flow visualization & stage filter.
 * Drives table filtering via onSelectStage and displays live plant metrics when records are passed.
 */
export function TankerFlowAnimation({
  chips = {},
  selectedStage = '',
  onSelectStage,
  records = [],
  inPlantCount = 0,
  waitingTooLongCount = 0,
  qcRejectedCount = 0,
  totalTankersCount = 0,
  teamUserCounts = {},
  className = '',
}: TankerFlowAnimationProps) {
  const { lang } = useTranslation();
  const uid = useId().replace(/:/g, '');
  const [demoOn, setDemoOn] = useState(false);
  const [demoStage, setDemoStage] = useState(STAGES[0].key);

  const activeStageKey = demoOn ? demoStage : selectedStage;
  const activeSpec = useMemo(() => STAGES.find((s) => s.key === activeStageKey) ?? null, [activeStageKey]);

  const handleStageSelect = (key: string) => {
    setDemoOn(false);
    if (onSelectStage) onSelectStage(key);
  };

  // Cycle through stages automatically when Auto Demo is toggled ON
  useEffect(() => {
    if (!demoOn) return;
    let idx = 0;
    setDemoStage(STAGES[0].key);
    const timer = window.setInterval(() => {
      idx = (idx + 1) % STAGES.length;
      setDemoStage(STAGES[idx].key);
    }, 2400);
    return () => window.clearInterval(timer);
  }, [demoOn]);

  // Compute live Gross, Net, Fat, SNF, and Silo fill from real records (or clean demo values in Auto Demo)
  const metrics = useMemo(() => {
    if (demoOn) {
      const demoGross = activeStageKey === 'tare_done' || activeStageKey === 'cip_done' || activeStageKey === 'exited' ? 6120 : 14820;
      const demoNet = ['unloaded', 'tare_done', 'cip_done', 'exited'].includes(activeStageKey) ? 8700 : 0;
      return {
        gross: demoGross,
        net: demoNet,
        siloPct: activeSpec?.siloFloor ?? 64,
        fat: '4.2%',
        snf: '8.5%',
      };
    }

    const matching = activeStageKey && activeStageKey !== 'in_plant' && activeStageKey !== 'waiting_too_long' && activeStageKey !== 'qc_rejected'
      ? records.filter((r) => (r.journey?.currentStageKey ?? r.current_stage ?? r.status) === activeStageKey)
      : records;

    const source = matching.length > 0 ? matching : records;
    let grossSum = 0;
    let netSum = 0;
    let fatSum = 0;
    let snfSum = 0;
    let qcCount = 0;

    for (const r of source) {
      grossSum += numField(r, 'gross_weight_kg', 'dispatched_kg');
      netSum += numField(r, 'net_milk_kg', 'net_weight_kg', 'total_litres', 'dispatched_litres');
      const f = numField(r, 'avg_fat', 'fat_pct', 'received_fat_pct');
      const s = numField(r, 'avg_snf', 'snf_pct', 'received_snf_pct');
      if (f > 0) {
        fatSum += f;
        snfSum += s;
        qcCount += 1;
      }
    }

    const unloadedOrLater =
      (chips.unloaded?.count ?? 0) +
      (chips.tare_done?.count ?? 0) +
      (chips.cip_done?.count ?? 0) +
      (chips.exited?.count ?? 0);
    const totalCount = Math.max(1, totalTankersCount || records.length);
    const computedSilo = activeSpec ? activeSpec.siloFloor : Math.min(95, Math.max(18, Math.round((unloadedOrLater / totalCount) * 100)));

    return {
      gross: Math.round(grossSum),
      net: Math.round(netSum),
      siloPct: computedSilo,
      fat: qcCount > 0 ? `${(fatSum / qcCount).toFixed(1)}%` : '—',
      snf: qcCount > 0 ? `${(snfSum / qcCount).toFixed(1)}%` : '—',
    };
  }, [demoOn, activeStageKey, activeSpec, records, chips, totalTankersCount]);

  // SVG element refs for smooth 60fps requestAnimationFrame transitions
  const truckRef = useRef<SVGGElement>(null);
  const gateArmRef = useRef<SVGGElement>(null);
  const tankFillRef = useRef<SVGRectElement>(null);
  const tankWaveRef = useRef<SVGPathElement>(null);
  const siloFillRef = useRef<SVGRectElement>(null);
  const siloWaveRef = useRef<SVGPathElement>(null);
  const hoseOuterRef = useRef<SVGPathElement>(null);
  const hoseInnerRef = useRef<SVGPathElement>(null);
  const flowMeterRef = useRef<SVGGElement>(null);
  const impellerRef = useRef<SVGGElement>(null);
  const pumpLedRef = useRef<SVGCircleElement>(null);
  const scanRef = useRef<SVGRectElement>(null);
  const sprayRef = useRef<SVGGElement>(null);
  const cipRingRef = useRef<SVGCircleElement>(null);
  const roadDashRef = useRef<SVGLineElement>(null);
  const spinRefs = useRef<(SVGGElement | null)[]>([]);
  const particleRefs = useRef<(SVGCircleElement | null)[]>([]);
  const qcGroupRefs = useRef<(SVGGElement | null)[]>([]);
  const qcLabelsRef = useRef<SVGGElement>(null);
  const sigRedRef = useRef<SVGCircleElement>(null);
  const sigGreenRef = useRef<SVGCircleElement>(null);

  const curRef = useRef({ truckX: 175, tankY: 152, siloP: 45, gate: 0, wheelAngle: 0 });
  const targetRef = useRef({
    truckX: 175,
    tankY: 152,
    siloP: 45,
    gate: 0,
    flowing: false,
    scan: false,
    cip: false,
    qc: true,
    exited: false,
  });

  useEffect(() => {
    const key = activeStageKey;
    const spec = activeSpec;
    targetRef.current = {
      truckX: key === 'exited' ? 30 : key === 'vehicle_entered' ? 245 : 175,
      tankY: spec?.tankY ?? 152,
      siloP: metrics.siloPct,
      gate: key === 'exited' ? -75 : key === 'vehicle_entered' ? -38 : 0,
      flowing: key === 'unloaded',
      scan: key === 'qc_done',
      cip: key === 'cip_done',
      qc: !key || ['qc_done', 'unloaded', 'tare_done', 'cip_done', 'exited', 'in_plant'].includes(key),
      exited: key === 'exited',
    };
  }, [activeStageKey, activeSpec, metrics.siloPct]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') return;
    let raf = 0;

    const tick = (now: number) => {
      const t = now / 1000;
      const cur = curRef.current;
      const tgt = targetRef.current;

      const dx = tgt.truckX - cur.truckX;
      cur.truckX += dx * 0.1;
      cur.tankY += (tgt.tankY - cur.tankY) * 0.1;
      cur.siloP += (tgt.siloP - cur.siloP) * 0.1;
      cur.gate += (tgt.gate - cur.gate) * 0.12;

      if (Math.abs(dx) > 0.6) {
        cur.wheelAngle = (cur.wheelAngle - dx * 1.4) % 360;
        spinRefs.current.forEach((w) => {
          if (w) w.setAttribute('transform', `rotate(${cur.wheelAngle.toFixed(1)})`);
        });
        if (roadDashRef.current) roadDashRef.current.setAttribute('stroke-dashoffset', ((t * 40) % 42).toFixed(1));
      }

      if (truckRef.current) truckRef.current.setAttribute('transform', `translate(${cur.truckX.toFixed(1)},0)`);
      if (gateArmRef.current) gateArmRef.current.setAttribute('transform', `rotate(${cur.gate.toFixed(1)} 68 242)`);
      if (tankFillRef.current) tankFillRef.current.setAttribute('y', cur.tankY.toFixed(1));
      if (tankWaveRef.current) tankWaveRef.current.setAttribute('d', wavePath(cur.tankY, 3, t * 2.4, 132, 320, 234));

      const siloH = (cur.siloP / 100) * 176;
      const siloY = 254 - siloH;
      if (siloFillRef.current) {
        siloFillRef.current.setAttribute('y', siloY.toFixed(1));
        siloFillRef.current.setAttribute('height', siloH.toFixed(1));
      }
      if (siloWaveRef.current) {
        siloWaveRef.current.setAttribute('d', siloH > 1 ? wavePath(siloY, 2.8, t * 2.0, 774, 94, 258) : '');
      }

      const hoseOp = tgt.flowing ? '1' : '0';
      if (hoseOuterRef.current) hoseOuterRef.current.setAttribute('opacity', hoseOp);
      if (hoseInnerRef.current) hoseInnerRef.current.setAttribute('opacity', hoseOp);
      if (flowMeterRef.current) flowMeterRef.current.setAttribute('opacity', hoseOp);
      if (hoseOuterRef.current) {
        const len = hoseOuterRef.current.getTotalLength();
        particleRefs.current.forEach((p, i) => {
          if (!p) return;
          if (!tgt.flowing) {
            p.setAttribute('opacity', '0');
            return;
          }
          const pt = hoseOuterRef.current!.getPointAtLength(((t * 0.65 + i / 12) % 1) * len);
          p.setAttribute('cx', pt.x.toFixed(1));
          p.setAttribute('cy', pt.y.toFixed(1));
          p.setAttribute('opacity', '1');
        });
      }
      if (pumpLedRef.current) {
        pumpLedRef.current.setAttribute('fill', tgt.flowing ? (Math.sin(t * 10) > 0 ? '#16a34a' : '#86efac') : '#94a3b8');
      }
      if (tgt.flowing && impellerRef.current) {
        impellerRef.current.setAttribute('transform', `translate(22,21) rotate(${((t * 360) % 360).toFixed(1)})`);
      }

      if (scanRef.current) {
        scanRef.current.setAttribute('opacity', tgt.scan ? '1' : '0');
        scanRef.current.setAttribute('transform', `translate(0,${((Math.sin(t * 3) + 1) * 50).toFixed(1)})`);
      }

      qcGroupRefs.current.forEach((g) => {
        if (g) g.setAttribute('transform', `scale(${tgt.qc ? 1 : 0})`);
      });
      if (qcLabelsRef.current) qcLabelsRef.current.setAttribute('opacity', tgt.qc ? '1' : '0');

      if (sprayRef.current) {
        sprayRef.current.setAttribute('opacity', tgt.cip ? (0.55 + 0.45 * Math.abs(Math.sin(t * 8))).toFixed(2) : '0');
      }
      if (cipRingRef.current) cipRingRef.current.setAttribute('transform', `rotate(${((t * 280) % 360).toFixed(1)} 0 -3)`);

      if (sigGreenRef.current) sigGreenRef.current.setAttribute('fill', tgt.exited ? '#22c55e' : '#334155');
      if (sigRedRef.current) sigRedRef.current.setAttribute('fill', tgt.exited ? '#334155' : '#ef4444');

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const statusLabel = activeSpec
    ? activeSpec.key === 'exited'
      ? `✓ CLEARED (${chips[activeSpec.key]?.count ?? 0})`
      : `${(lang === 'ta' ? activeSpec.ta : activeSpec.en).toUpperCase()} (${chips[activeSpec.key]?.count ?? 0})`
    : activeStageKey === 'in_plant'
    ? `IN PLANT (${inPlantCount})`
    : `LIVE OVERVIEW (${totalTankersCount || records.length})`;

  return (
    <section className={`card card-body motion-item ${className}`.trim()} style={{ marginBottom: '1rem' }}>
      {/* Top Bar: Title + Filter Summary Pills + Auto Demo */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text)' }}>
            {lang === 'ta' ? 'பால் டேங்கர் செயல்பாடு' : 'Live Plant Tanker Sequence'}
          </h2>
          <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            {lang === 'ta' ? 'நிலையைத் தேர்ந்தெடுத்து டேங்கர்களை வடிகட்டவும்' : 'Click any plant station or stage below to filter tanker records.'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className={`rp-chip${!activeStageKey ? ' active' : ''}`} onClick={() => handleStageSelect('')}>
            All ({totalTankersCount || records.length})
          </button>
          <button type="button" className={`rp-chip${activeStageKey === 'in_plant' ? ' active' : ''}`} onClick={() => handleStageSelect(activeStageKey === 'in_plant' ? '' : 'in_plant')}>
            In Plant ({inPlantCount})
          </button>
          {waitingTooLongCount > 0 && (
            <button type="button" className={`rp-chip${activeStageKey === 'waiting_too_long' ? ' active' : ''}`} onClick={() => handleStageSelect(activeStageKey === 'waiting_too_long' ? '' : 'waiting_too_long')}>
              Delayed ({waitingTooLongCount})
            </button>
          )}
          {qcRejectedCount > 0 && (
            <button type="button" className={`rp-chip${activeStageKey === 'qc_rejected' ? ' active' : ''}`} onClick={() => handleStageSelect(activeStageKey === 'qc_rejected' ? '' : 'qc_rejected')}>
              QC Rejected ({qcRejectedCount})
            </button>
          )}
          <button type="button" className={`rp-chip${demoOn ? ' active' : ''}`} onClick={() => setDemoOn((v) => !v)}>
            {demoOn ? '⏸ Auto Demo: ON' : '▶ Auto Demo'}
          </button>
        </div>
      </div>

      {/* Dedicated Live Metrics Strip (above SVG so nothing overlaps) */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div
            role="button"
            tabIndex={0}
            title="Click to filter: Gross Weighment"
            onClick={() => handleStageSelect(activeStageKey === 'gross_done' ? '' : 'gross_done')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleStageSelect(activeStageKey === 'gross_done' ? '' : 'gross_done'); }}
            className="tanker-flow-clickable"
            style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 10, padding: '6px 14px', minWidth: 132 }}
          >
            <small style={{ display: 'block', fontSize: 10, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
              Gross Weight (kg)
            </small>
            <b style={{ fontSize: 18, color: 'var(--warning)', fontVariantNumeric: 'tabular-nums' }}>
              {metrics.gross.toLocaleString('en-IN')}
            </b>
          </div>

          <div
            role="button"
            tabIndex={0}
            title="Click to filter: Tare Weighment & Net Weight"
            onClick={() => handleStageSelect(activeStageKey === 'tare_done' ? '' : 'tare_done')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleStageSelect(activeStageKey === 'tare_done' ? '' : 'tare_done'); }}
            className="tanker-flow-clickable"
            style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 10, padding: '6px 14px', minWidth: 132 }}
          >
            <small style={{ display: 'block', fontSize: 10, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
              Net Milk (L)
            </small>
            <b style={{ fontSize: 18, color: 'var(--primary)', fontVariantNumeric: 'tabular-nums' }}>
              {metrics.net.toLocaleString('en-IN')}
            </b>
          </div>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontSize: '0.78rem',
            fontWeight: 700,
            letterSpacing: '0.05em',
            color: '#ffffff',
            background: activeStageKey === 'exited' ? 'var(--success)' : 'var(--primary)',
            padding: '7px 14px',
            borderRadius: 999,
            boxShadow: '0 4px 14px rgba(37, 139, 214, 0.22)',
          }}
        >
          <span className="tanker-flow-phase-dot" style={{ background: '#ffffff' }} />
          <span>{statusLabel}</span>
        </div>
      </div>

      {/* Realistic Plant SVG */}
      <div style={{ border: '1px solid var(--border)', borderRadius: 14, background: 'linear-gradient(180deg, #f8fbff 0%, #f1f5f9 100%)', overflow: 'hidden' }}>
        <svg viewBox="0 0 960 330" style={{ display: 'block', width: '100%', height: 'auto' }} role="img" aria-label="Realistic milk tanker plant sequence">
          <defs>
            <pattern id={`${uid}-grid`} width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="1.5" cy="1.5" r="1" fill="#cbd5e1" opacity="0.45" />
            </pattern>
            <pattern id={`${uid}-hazard`} width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="7" height="14" fill="#f59e0b" />
              <rect x="7" width="7" height="14" fill="#1e293b" />
            </pattern>
            <linearGradient id={`${uid}-steelV`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.28" stopColor="#e2e8f0" />
              <stop offset="0.68" stopColor="#94a3b8" />
              <stop offset="1" stopColor="#cbd5e1" />
            </linearGradient>
            <linearGradient id={`${uid}-steelH`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#94a3b8" />
              <stop offset="0.3" stopColor="#ffffff" />
              <stop offset="0.72" stopColor="#cbd5e1" />
              <stop offset="1" stopColor="#64748b" />
            </linearGradient>
            <linearGradient id={`${uid}-cab`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#38a0ea" />
              <stop offset="0.55" stopColor="#258bd6" />
              <stop offset="1" stopColor="#175d96" />
            </linearGradient>
            <linearGradient id={`${uid}-glass`} x1="0" x2="1" y1="0" y2="1">
              <stop offset="0" stopColor="#e0f2fe" />
              <stop offset="0.6" stopColor="#7dd3fc" />
              <stop offset="1" stopColor="#0284c7" />
            </linearGradient>
            <linearGradient id={`${uid}-milk`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="1" stopColor="#f3ebd8" />
            </linearGradient>
            <linearGradient id={`${uid}-scan`} x1="0" x2="1">
              <stop offset="0" stopColor="#258bd6" stopOpacity="0" />
              <stop offset="0.5" stopColor="#258bd6" stopOpacity="0.95" />
              <stop offset="1" stopColor="#258bd6" stopOpacity="0" />
            </linearGradient>
            <clipPath id={`${uid}-tankClip`}>
              <rect x="132" y="122" width="320" height="106" rx="22" />
            </clipPath>
            <clipPath id={`${uid}-siloClip`}>
              <rect x="774" y="78" width="94" height="176" />
            </clipPath>
          </defs>

          <rect width="960" height="330" fill={`url(#${uid}-grid)`} />
          <rect x="150" y="20" width="460" height="8" rx="4" fill="#cbd5e1" opacity="0.6" />
          <line x1="180" y1="28" x2="180" y2="275" stroke="#cbd5e1" strokeWidth="3" opacity="0.45" />
          <line x1="580" y1="28" x2="580" y2="275" stroke="#cbd5e1" strokeWidth="3" opacity="0.45" />

          <rect x="0" y="275" width="960" height="55" fill="#e2e8f0" opacity="0.55" />
          <line x1="0" y1="275" x2="960" y2="275" stroke="#94a3b8" strokeWidth="2" />
          <line ref={roadDashRef} x1="0" y1="292" x2="960" y2="292" stroke="#64748b" strokeWidth="2.5" strokeDasharray="24 18" />

          {/* 1. Security Gate Cabin & Boom Barrier */}
          <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'vehicle_entered' ? '' : 'vehicle_entered')}>
            <title>Click to filter: Security Gate Inward Entry</title>
            <rect x="18" y="182" width="44" height="93" rx="4" fill="#334155" />
            <rect x="24" y="192" width="32" height="24" rx="3" fill={`url(#${uid}-glass)`} />
            <rect x="14" y="176" width="52" height="8" rx="2" fill="#1e293b" />
            <g ref={gateArmRef}>
              <rect x="68" y="238" width="96" height="7" rx="3.5" fill={`url(#${uid}-hazard)`} />
            </g>
            <circle cx="68" cy="242" r="6" fill="#475569" />
            <text x="40" y="315" textAnchor="middle" fontSize="10" fontWeight="700" fill="#64748b">SECURITY GATE</text>
          </g>

          {/* Traffic Signal -> Exit */}
          <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'exited' ? '' : 'exited')}>
            <title>Click to filter: Security Gate Outward</title>
            <rect x="64" y="168" width="14" height="34" rx="4" fill="#0f172a" />
            <circle ref={sigRedRef} cx="71" cy="177" r="3.8" fill="#ef4444" />
            <circle ref={sigGreenRef} cx="71" cy="191" r="3.8" fill="#334155" />
            <text x="71" y="162" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#16a34a">EXIT</text>
          </g>

          {/* 2. Weighbridge Deck + LED Board */}
          <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'gross_done' ? '' : 'gross_done')}>
            <title>Click to filter: Gross Weighment</title>
            <rect x="165" y="272" width="465" height="8" rx="2" fill="#334155" />
            <rect x="168" y="268" width="459" height="6" rx="2" fill={`url(#${uid}-hazard)`} />
            <rect x="16" y="16" width="214" height="34" rx="7" fill="#0f172a" stroke="#334155" strokeWidth="1.5" />
            <text x="123" y="33" textAnchor="middle" dominantBaseline="central" fontSize="11.5" fontWeight="700" fill="#38bdf8" fontFamily="monospace">
              WEIGHBRIDGE: {metrics.gross.toLocaleString('en-IN')} KG
            </text>
            <text x="320" y="315" textAnchor="middle" fontSize="10" fontWeight="700" fill="#64748b">WEIGHBRIDGE DECK</text>
          </g>

          {/* 3. QC Lab Bay Post */}
          <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'qc_done' ? '' : 'qc_done')}>
            <title>Click to filter: QC Sampling & Testing</title>
            <rect x="557" y="28" width="6" height="247" fill="#64748b" opacity="0.35" />
            <text x="560" y="315" textAnchor="middle" fontSize="10" fontWeight="700" fill="#64748b">QC LAB BAY</text>
          </g>

          {/* 4. Hose, Pump & Silo */}
          <path ref={hoseOuterRef} d="M582 222 C 625 222 630 250 676 250" fill="none" stroke="#64748b" strokeWidth="8" strokeLinecap="round" opacity="0" />
          <path ref={hoseInnerRef} d="M582 222 C 625 222 630 250 676 250" fill="none" stroke="#e2e8f0" strokeWidth="2" strokeDasharray="5 5" opacity="0" />
          <g>
            {Array.from({ length: 12 }).map((_, i) => (
              <circle key={i} ref={(el) => { particleRefs.current[i] = el; }} r={2.8} fill="#fffdf6" stroke="#cbd5e1" strokeWidth="0.8" opacity="0" />
            ))}
          </g>

          <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'unloaded' ? '' : 'unloaded')} transform="translate(674, 232)">
            <title>Click to filter: Milk Unloading / Reception</title>
            <rect x="0" y="0" width="44" height="42" rx="6" fill="#334155" stroke="#1e293b" />
            <circle cx="22" cy="21" r="11" fill="#0f172a" />
            <g ref={impellerRef} transform="translate(22,21)">
              <line x1="-7" y1="0" x2="7" y2="0" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="0" y1="-7" x2="0" y2="7" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" />
            </g>
            <path d="M44 20 H98" stroke="#64748b" strokeWidth="6" />
          </g>
          <g ref={flowMeterRef} opacity="0">
            <rect x="650" y="192" width="92" height="26" rx="8" fill="#ffffff" stroke="#cbd5e1" />
            <text x="696" y="209" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a">1,250 L/min</text>
          </g>

          {/* Silo */}
          <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'unloaded' ? '' : 'unloaded')}>
            <title>Click to filter: Milk Unloading / Reception</title>
            <line x1="784" y1="254" x2="776" y2="275" stroke="#475569" strokeWidth="5" />
            <line x1="858" y1="254" x2="866" y2="275" stroke="#475569" strokeWidth="5" />
            <path d="M770 250 L872 250 L842 273 L800 273 Z" fill={`url(#${uid}-steelH)`} stroke="#64748b" strokeWidth="1.2" />
            <rect x="768" y="76" width="106" height="176" rx="4" fill={`url(#${uid}-steelH)`} stroke="#64748b" strokeWidth="1.2" />
            <path d="M768 78 Q821 38 874 78 Z" fill={`url(#${uid}-steelH)`} stroke="#64748b" strokeWidth="1.2" />
            <rect x="811" y="34" width="20" height="16" rx="3" fill="#258bd6" />
            <g clipPath={`url(#${uid}-siloClip)`}>
              <rect ref={siloFillRef} x="774" y="254" width="94" height="0" fill={`url(#${uid}-milk)`} />
              <path ref={siloWaveRef} fill="#ffffff" />
            </g>
            <rect x="778" y="94" width="6" height="146" rx="3" fill="#0f172a" opacity="0.2" />
            <line x1="768" y1="134" x2="874" y2="134" stroke="#64748b" strokeOpacity="0.45" />
            <line x1="768" y1="194" x2="874" y2="194" stroke="#64748b" strokeOpacity="0.45" />
            <line x1="878" y1="88" x2="878" y2="252" stroke="#475569" strokeWidth="2" />
            <line x1="886" y1="88" x2="886" y2="252" stroke="#475569" strokeWidth="2" />
            <g stroke="#475569" strokeWidth="1.5">
              {[108, 128, 148, 168, 188, 208, 228].map((y) => (
                <line key={y} x1="878" y1={y} x2="886" y2={y} />
              ))}
            </g>
            <text x="821" y="315" textAnchor="middle" fontSize="10" fontWeight="700" fill="#64748b" letterSpacing="1.2">SILO</text>
          </g>

          {/* 5. 3-Compartment Insulated Tanker */}
          <g ref={truckRef} transform="translate(175, 0)">
            <ellipse cx="235" cy="274" rx="238" ry="6" fill="#0f172a" opacity="0.1" />
            <rect x="108" y="88" width="7" height="44" rx="3" fill="#475569" />
            <rect x="14" y="232" width="444" height="12" rx="3" fill="#1e293b" />
            <rect x="6" y="214" width="12" height="24" rx="3" fill="#334155" />
            <rect x="6" y="164" width="6" height="14" rx="2" fill="#fde68a" />

            <path d="M16 164 Q16 130 38 126 L74 120 Q100 118 114 140 L120 232 L16 232 Z" fill={`url(#${uid}-cab)`} />
            <path d="M26 148 Q28 134 46 132 L72 129 Q88 129 98 148 L98 164 L26 164 Z" fill={`url(#${uid}-glass)`} />
            <path d="M32 142 L56 138" stroke="#ffffff" strokeWidth="2" opacity="0.65" strokeLinecap="round" />
            <rect x="62" y="194" width="18" height="3.5" rx="1.5" fill="#0f172a" opacity="0.4" />
            <rect x="16" y="214" width="104" height="18" fill="#0f172a" opacity="0.18" />

            <rect x="132" y="122" width="320" height="106" rx="22" fill={`url(#${uid}-steelV)`} stroke="#64748b" strokeWidth="1.4" />
            <g clipPath={`url(#${uid}-tankClip)`}>
              <rect x="132" y="122" width="320" height="106" fill="#0f172a" opacity="0.05" />
              <rect ref={tankFillRef} x="132" y="152" width="320" height="82" fill={`url(#${uid}-milk)`} />
              <path ref={tankWaveRef} fill="#ffffff" />
              <rect ref={scanRef} x="132" y="122" width="320" height="7" fill={`url(#${uid}-scan)`} opacity="0" />
            </g>
            <path d="M156 134 Q292 128 432 134" stroke="#ffffff" strokeWidth="3" fill="none" opacity="0.7" strokeLinecap="round" />
            <line x1="238" y1="123" x2="238" y2="227" stroke="#64748b" strokeWidth="2" strokeDasharray="4 3" opacity="0.65" />
            <line x1="346" y1="123" x2="346" y2="227" stroke="#64748b" strokeWidth="2" strokeDasharray="4 3" opacity="0.65" />
            <text x="185" y="216" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#475569">FC</text>
            <text x="292" y="216" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#475569">MC</text>
            <text x="398" y="216" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#475569">BC</text>

            {/* 3 Top Manhole Hatches -> CIP */}
            <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'cip_done' ? '' : 'cip_done')}>
              <title>Click to filter: CIP - Cleaning In Place</title>
              <rect x="174" y="110" width="22" height="12" rx="3" fill="#cbd5e1" stroke="#64748b" />
              <rect x="281" y="110" width="22" height="12" rx="3" fill="#cbd5e1" stroke="#64748b" />
              <rect x="387" y="110" width="22" height="12" rx="3" fill="#cbd5e1" stroke="#64748b" />
            </g>

            <rect x="406" y="176" width="38" height="46" rx="5" fill="#1e293b" />
            <circle cx="425" cy="190" r="4" fill="#f59e0b" />
            <circle ref={pumpLedRef} cx="425" cy="206" r="4.5" fill="#94a3b8" />

            {/* CIP 3-Head Spray Jets */}
            <g ref={sprayRef} opacity="0">
              {[185, 292, 398].map((cx, idx) => (
                <g key={cx} transform={`translate(${cx},110)`}>
                  <path d="M0 0 L-22 -36 M0 0 L0 -44 M0 0 L22 -36" stroke="#258bd6" strokeWidth="2.5" strokeLinecap="round" />
                  <circle cy="-3" r="5" fill="#7dd3fc" />
                  {idx === 1 && <circle ref={cipRingRef} cy="-3" r="14" fill="none" stroke="#258bd6" strokeWidth="2" strokeDasharray="5 5" />}
                </g>
              ))}
            </g>

            {/* QC Badges */}
            <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'qc_done' ? '' : 'qc_done')}>
              <title>Click to filter: QC Sampling & Testing</title>
              {[185, 292, 398].map((cx, idx) => (
                <g key={cx} transform={`translate(${cx} 84)`}>
                  <g ref={(el) => { qcGroupRefs.current[idx] = el; }}>
                    <circle r="12" fill="#16a34a" />
                    <path d="M-5 0 L-1.5 4 L5 -4" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </g>
                </g>
              ))}
              <g ref={qcLabelsRef} fontSize="10" fontWeight="700" fill="#0f172a" textAnchor="middle">
                <rect x="150" y="48" width="70" height="20" rx="6" fill="#ffffff" stroke="#e2e8f0" />
                <text x="185" y="58" dominantBaseline="central">Fat {metrics.fat}</text>
                <rect x="255" y="48" width="74" height="20" rx="6" fill="#ffffff" stroke="#e2e8f0" />
                <text x="292" y="58" dominantBaseline="central">SNF {metrics.snf}</text>
                <rect x="352" y="48" width="92" height="20" rx="6" fill="#ffffff" stroke="#e2e8f0" />
                <text x="398" y="58" dominantBaseline="central">COB · Seal OK</text>
              </g>
            </g>

            {/* Mudguards & Alloy Wheels */}
            <path d="M28 232 Q50 210 72 232" fill="#0f172a" />
            <path d="M180 232 Q204 208 228 232" fill="#0f172a" />
            <path d="M362 232 Q386 208 410 232" fill="#0f172a" />
            <path d="M402 232 Q424 208 446 232" fill="#0f172a" />

            {[50, 204, 386, 424].map((wx, idx) => (
              <g key={wx} transform={`translate(${wx} 252)`}>
                <circle r="19" fill="#111827" />
                <g ref={(el) => { spinRefs.current[idx] = el; }}>
                  <circle r="11" fill="#e2e8f0" />
                  <circle r="4" fill="#64748b" />
                  <g stroke="#64748b" strokeWidth="2.2">
                    <line x1="-9" y1="0" x2="9" y2="0" />
                    <line x1="0" y1="-9" x2="0" y2="9" />
                  </g>
                </g>
              </g>
            ))}
          </g>
        </svg>
      </div>

      {/* Active Process Checklist Strip */}
      <div
        style={{
          marginTop: 12,
          background: 'var(--primary-light)',
          border: '1px solid rgba(37, 139, 214, 0.22)',
          borderRadius: 10,
          padding: '9px 14px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <strong style={{ fontSize: '0.85rem', color: 'var(--primary-dark)' }}>
            {activeSpec ? (lang === 'ta' ? activeSpec.ta : activeSpec.en) : 'All Plant Stages'}
          </strong>
          <span style={{ marginLeft: 8, fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {activeSpec ? `Handled by ${activeSpec.teamLabel} Team` : 'Click any station or stage below to filter'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: '0.78rem', fontWeight: 600 }}>
          {(activeSpec
            ? lang === 'ta'
              ? activeSpec.stepsTa
              : activeSpec.stepsEn
            : [
                `✓ ${chips.exited?.count ?? 0} Cleared`,
                `● ${inPlantCount} In Plant`,
                `○ ${chips.on_the_way?.count ?? 0} On the way`,
              ]
          ).map((st) => (
            <span
              key={st}
              style={{
                color: st.startsWith('✓') ? 'var(--success)' : st.startsWith('●') ? 'var(--primary-dark)' : 'var(--text-muted)',
              }}
            >
              {st}
            </span>
          ))}
        </div>
      </div>

      {/* Connected 7-Stage Stepper Track */}
      <div className="tanker-flow-stepper">
        {STAGES.map((s, i) => {
          const count = chips[s.key]?.count ?? 0;
          const delayed = chips[s.key]?.delayedCount ?? 0;
          const isActive = activeStageKey === s.key;
          const userCount = teamUserCounts[s.team] ?? 0;
          return (
            <button
              key={s.key}
              type="button"
              className={`tanker-flow-step${count > 0 ? ' has-data' : ''}${isActive ? ' active' : ''}`}
              onClick={() => handleStageSelect(isActive ? '' : s.key)}
              title={`${s.teamLabel} Team${userCount ? ` (${userCount} active)` : ''}${delayed > 0 ? ` · ${delayed} delayed` : ''}`}
            >
              <div className="tanker-flow-node">{String(i + 1).padStart(2, '0')}</div>
              <span style={{ display: 'block', marginTop: 8, fontSize: 11, fontWeight: 700, color: 'var(--text)', lineHeight: 1.25 }}>
                {lang === 'ta' ? s.ta : s.en}
              </span>
              <span style={{ display: 'block', marginTop: 3, marginBottom: 8, fontSize: 9.5, fontWeight: 600, color: 'var(--text-muted)' }}>
                {s.teamLabel} Team
              </span>
              <span className="tanker-flow-cnt">
                {count} {count === 1 ? 'tanker' : 'tankers'}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
