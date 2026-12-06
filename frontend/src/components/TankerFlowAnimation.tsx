import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../context/LanguageContext';
import type { StageChipData } from './StagePipeline';
import aavinLogo from '../assets/aavin-logo.png';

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
 * Common 3D & shadow-enhanced interactive 7-stage plant tanker flow visualization & stage filter.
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

    const getStatus = (r: Record<string, any>) =>
      String(r.journey?.tripStatus ?? r.trip_status ?? r.current_stage ?? r.status ?? '');

    const source = activeStageKey
      ? records.filter((r) => {
          const st = getStatus(r);
          if (activeStageKey === 'in_plant') {
            return ['vehicle_entered', 'gross_done', 'qc_done', 'unloaded', 'tare_done', 'cip_done', 'cip_unsatisfied'].includes(st);
          }
          if (activeStageKey === 'waiting_too_long') return Boolean(r.journey?.isOverLimit);
          if (activeStageKey === 'qc_rejected') return st === 'qc_rejected' || Boolean(r.journey?.isQcRejected);
          return st === activeStageKey;
        })
      : records;

    let grossSum = 0;
    let netSum = 0;
    let fatSum = 0;
    let snfSum = 0;
    let qcCount = 0;

    for (const r of source) {
      const calc = r.journey?.calculated;
      const g = Number(calc?.gross_weight_kg ?? r.gross_weight_kg ?? 0);
      if (Number.isFinite(g) && g > 0) grossSum += g;
      const n = Number(calc?.net_weight_kg ?? r.net_weight_kg ?? r.net_milk_kg ?? 0);
      if (Number.isFinite(n) && n > 0) netSum += n;
      const f = numField(r, 'received_fat_pct', 'dispatch_fat_pct', 'avg_fat', 'fat_pct');
      const s = numField(r, 'received_snf_pct', 'dispatch_snf_pct', 'avg_snf', 'snf_pct');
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

      const bounce = Math.abs(dx) > 1.2 ? Math.sin(t * 18) * 1.1 : 0;

      if (Math.abs(dx) > 0.6) {
        cur.wheelAngle = (cur.wheelAngle - dx * 1.4) % 360;
        spinRefs.current.forEach((w) => {
          if (w) w.setAttribute('transform', `rotate(${cur.wheelAngle.toFixed(1)})`);
        });
        if (roadDashRef.current) roadDashRef.current.setAttribute('stroke-dashoffset', ((t * 40) % 42).toFixed(1));
      }

      if (truckRef.current) truckRef.current.setAttribute('transform', `translate(${cur.truckX.toFixed(1)},${bounce.toFixed(2)})`);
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

  const ta = lang === 'ta';
  const teamTa = (team: string) => (team === 'gate' ? 'நுழைவாயில்' : team === 'qc' ? 'தரக்கட்டுப்பாடு' : team === 'unloading' ? 'பால் இறக்குதல்' : team);
  const statusLabel = activeSpec
    ? activeSpec.key === 'exited'
      ? `✓ ${ta ? 'முடிந்தது' : 'CLEARED'} (${chips[activeSpec.key]?.count ?? 0})`
      : `${(ta ? activeSpec.ta : activeSpec.en).toUpperCase()} (${chips[activeSpec.key]?.count ?? 0})`
    : activeStageKey === 'in_plant'
    ? `${ta ? 'ஆலையில்' : 'IN PLANT'} (${inPlantCount})`
    : `${ta ? 'நேரலை நிலை' : 'LIVE OVERVIEW'} (${totalTankersCount || records.length})`;

  return (
    <section
      className={`card card-body motion-item ${className}`.trim()}
      style={{
        marginBottom: '1rem',
        boxShadow: '0 14px 36px -8px rgba(15, 23, 42, 0.08), 0 4px 12px rgba(37, 139, 214, 0.05)',
      }}
    >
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
            {ta ? 'அனைத்தும்' : 'All'} ({totalTankersCount || records.length})
          </button>
          <button type="button" className={`rp-chip${activeStageKey === 'in_plant' ? ' active' : ''}`} onClick={() => handleStageSelect(activeStageKey === 'in_plant' ? '' : 'in_plant')}>
            {ta ? 'ஆலையில்' : 'In Plant'} ({inPlantCount})
          </button>
          {waitingTooLongCount > 0 && (
            <button type="button" className={`rp-chip${activeStageKey === 'waiting_too_long' ? ' active' : ''}`} onClick={() => handleStageSelect(activeStageKey === 'waiting_too_long' ? '' : 'waiting_too_long')}>
              {ta ? 'தாமதம்' : 'Delayed'} ({waitingTooLongCount})
            </button>
          )}
          {qcRejectedCount > 0 && (
            <button type="button" className={`rp-chip${activeStageKey === 'qc_rejected' ? ' active' : ''}`} onClick={() => handleStageSelect(activeStageKey === 'qc_rejected' ? '' : 'qc_rejected')}>
              {ta ? 'QC நிராகரிப்பு' : 'QC Rejected'} ({qcRejectedCount})
            </button>
          )}
          <button type="button" className={`rp-chip${demoOn ? ' active' : ''}`} onClick={() => setDemoOn((v) => !v)}>
            {demoOn ? (ta ? '⏸ தானியங்கி காட்சி: ON' : '⏸ Auto Demo: ON') : (ta ? '▶ தானியங்கி காட்சி' : '▶ Auto Demo')}
          </button>
        </div>
      </div>

      {/* Dedicated Live Metrics Strip */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div
            role="button"
            tabIndex={0}
            title="Click to filter: Gross Weighment"
            onClick={() => handleStageSelect(activeStageKey === 'gross_done' ? '' : 'gross_done')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleStageSelect(activeStageKey === 'gross_done' ? '' : 'gross_done'); }}
            className="tanker-flow-clickable"
            style={{
              background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: '7px 14px',
              minWidth: 136,
              boxShadow: '0 4px 12px rgba(15, 23, 42, 0.05), inset 0 1px 0 #ffffff',
            }}
          >
            <small style={{ display: 'block', fontSize: 10, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
              {ta ? 'மொத்த எடை (கி.கி)' : 'Gross Weight (kg)'}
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
            style={{
              background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: '7px 14px',
              minWidth: 136,
              boxShadow: '0 4px 12px rgba(15, 23, 42, 0.05), inset 0 1px 0 #ffffff',
            }}
          >
            <small style={{ display: 'block', fontSize: 10, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
              {ta ? 'நிகர பால் (கி.கி)' : 'Net Milk (kg)'}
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
            background: activeStageKey === 'exited'
              ? 'linear-gradient(135deg, #22c55e 0%, #15803d 100%)'
              : 'linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%)',
            padding: '8px 15px',
            borderRadius: 999,
            boxShadow: '0 6px 18px rgba(37, 139, 214, 0.28), inset 0 1px 0 rgba(255,255,255,0.25)',
          }}
        >
          <span className="tanker-flow-phase-dot" style={{ background: '#ffffff' }} />
          <span>{statusLabel}</span>
        </div>
      </div>

      {/* 3D & Shadow Realistic Plant SVG */}
      <div
        style={{
          border: '1px solid var(--border)',
          borderRadius: 16,
          background: 'linear-gradient(180deg, #eef6fd 0%, #f8fafc 68%, #e2e8f0 100%)',
          boxShadow: 'inset 0 2px 10px rgba(15, 23, 42, 0.04), 0 6px 20px rgba(15, 23, 42, 0.05)',
          overflow: 'hidden',
        }}
      >
        <svg viewBox="0 0 960 336" style={{ display: 'block', width: '100%', height: 'auto' }} role="img" aria-label="3D Milk tanker plant sequence">
          <defs>
            <filter id={`${uid}-shadowSoft`} x="-15%" y="-15%" width="130%" height="140%">
              <feDropShadow dx="2" dy="5" stdDeviation="4" floodColor="#0f172a" floodOpacity="0.16" />
            </filter>
            <filter id={`${uid}-shadowDeep`} x="-20%" y="-20%" width="145%" height="150%">
              <feDropShadow dx="4" dy="8" stdDeviation="6" floodColor="#0f172a" floodOpacity="0.24" />
            </filter>
            <filter id={`${uid}-glowBlue`} x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="0" stdDeviation="4" floodColor="#258bd6" floodOpacity="0.65" />
            </filter>

            <pattern id={`${uid}-grid`} width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="1.5" cy="1.5" r="1" fill="#94a3b8" opacity="0.28" />
            </pattern>
            <pattern id={`${uid}-hazard`} width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="7" height="14" fill="#f59e0b" />
              <rect x="7" width="7" height="14" fill="#1e293b" />
            </pattern>

            <linearGradient id={`${uid}-tank3d`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#cbd5e1" />
              <stop offset="0.14" stopColor="#ffffff" />
              <stop offset="0.32" stopColor="#f1f5f9" />
              <stop offset="0.65" stopColor="#94a3b8" />
              <stop offset="0.86" stopColor="#64748b" />
              <stop offset="1" stopColor="#cbd5e1" />
            </linearGradient>
            <linearGradient id={`${uid}-silo3d`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#64748b" />
              <stop offset="0.18" stopColor="#e2e8f0" />
              <stop offset="0.34" stopColor="#ffffff" />
              <stop offset="0.62" stopColor="#cbd5e1" />
              <stop offset="0.88" stopColor="#64748b" />
              <stop offset="1" stopColor="#475569" />
            </linearGradient>
            <linearGradient id={`${uid}-cab3d`} x1="0" x2="1" y1="0" y2="1">
              <stop offset="0" stopColor="#60b5f7" />
              <stop offset="0.45" stopColor="#258bd6" />
              <stop offset="1" stopColor="#134e82" />
            </linearGradient>
            <linearGradient id={`${uid}-glass3d`} x1="0" x2="1" y1="0" y2="1">
              <stop offset="0" stopColor="#f0f9ff" />
              <stop offset="0.5" stopColor="#7dd3fc" />
              <stop offset="1" stopColor="#0369a1" />
            </linearGradient>
            <linearGradient id={`${uid}-milk3d`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.6" stopColor="#faf6ed" />
              <stop offset="1" stopColor="#e7dec8" />
            </linearGradient>
            <linearGradient id={`${uid}-headlight`} x1="1" x2="0" y1="0.5" y2="0.5">
              <stop offset="0" stopColor="#fef08a" stopOpacity="0.55" />
              <stop offset="1" stopColor="#fef08a" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`${uid}-scan`} x1="0" x2="1">
              <stop offset="0" stopColor="#258bd6" stopOpacity="0" />
              <stop offset="0.5" stopColor="#38bdf8" stopOpacity="0.95" />
              <stop offset="1" stopColor="#258bd6" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`${uid}-apron`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#cbd5e1" />
              <stop offset="1" stopColor="#94a3b8" />
            </linearGradient>
            <radialGradient id={`${uid}-wheelRim`} cx="40%" cy="35%" r="60%">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.55" stopColor="#cbd5e1" />
              <stop offset="1" stopColor="#64748b" />
            </radialGradient>

            <clipPath id={`${uid}-tankClip`}>
              <rect x="132" y="122" width="320" height="106" rx="22" />
            </clipPath>
            <clipPath id={`${uid}-siloClip`}>
              <rect x="774" y="78" width="94" height="176" />
            </clipPath>
          </defs>

          {/* 3D Bay Canopy & Concrete Road Apron */}
          <rect width="960" height="336" fill={`url(#${uid}-grid)`} />
          <polygon points="155,26 605,26 590,38 170,38" fill="#64748b" opacity="0.16" />
          <rect x="148" y="18" width="464" height="10" rx="4" fill={`url(#${uid}-tank3d)`} stroke="#94a3b8" filter={`url(#${uid}-shadowSoft)`} />
          <line x1="180" y1="28" x2="180" y2="275" stroke="#94a3b8" strokeWidth="4" opacity="0.45" />
          <line x1="580" y1="28" x2="580" y2="275" stroke="#94a3b8" strokeWidth="4" opacity="0.45" />

          <polygon points="0,275 960,275 960,336 0,336" fill={`url(#${uid}-apron)`} opacity="0.48" />
          <line x1="0" y1="275" x2="960" y2="275" stroke="#64748b" strokeWidth="2" />
          <line ref={roadDashRef} x1="0" y1="294" x2="960" y2="294" stroke="#475569" strokeWidth="2.5" strokeDasharray="24 18" />

          {/* 1. 3D Isometric Security Gate Cabin & Boom Barrier */}
          <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'vehicle_entered' ? '' : 'vehicle_entered')} filter={`url(#${uid}-shadowSoft)`}>
            <title>Click to filter: Security Gate Inward Entry</title>
            <ellipse cx="44" cy="277" rx="34" ry="5" fill="#0f172a" opacity="0.22" />
            <rect x="16" y="182" width="38" height="93" rx="3" fill="#334155" />
            <polygon points="54,182 66,188 66,275 54,275" fill="#1e293b" />
            <rect x="21" y="192" width="28" height="24" rx="3" fill={`url(#${uid}-glass3d)`} />
            <polygon points="10,182 58,182 70,188 18,188" fill="#0f172a" />
            <rect x="10" y="175" width="48" height="7" rx="2" fill="#1e293b" />
            <g ref={gateArmRef}>
              <rect x="68" y="238" width="96" height="7" rx="3.5" fill={`url(#${uid}-hazard)`} stroke="#1e293b" strokeWidth="0.6" />
            </g>
            <circle cx="68" cy="242" r="6.5" fill="#475569" stroke="#1e293b" />
            <text x="40" y="320" textAnchor="middle" fontSize="10" fontWeight="700" fill="#475569">SECURITY GATE</text>
          </g>

          {/* 3D Traffic Signal -> Exit */}
          <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'exited' ? '' : 'exited')} filter={`url(#${uid}-shadowSoft)`}>
            <title>Click to filter: Security Gate Outward</title>
            <rect x="64" y="168" width="16" height="35" rx="4" fill="#0f172a" stroke="#334155" />
            <circle ref={sigRedRef} cx="72" cy="177" r="4" fill="#ef4444" />
            <circle ref={sigGreenRef} cx="72" cy="191" r="4" fill="#334155" />
            <text x="72" y="161" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#16a34a">EXIT</text>
          </g>

          {/* 2. 3D Beveled Weighbridge Deck + Glowing LED Board */}
          <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'gross_done' ? '' : 'gross_done')}>
            <title>Click to filter: Gross Weighment</title>
            <rect x="160" y="262" width="475" height="66" fill="transparent" />
            <rect x="163" y="274" width="470" height="8" rx="3" fill="#0f172a" opacity="0.22" />
            <rect x="165" y="271" width="465" height="6" rx="2" fill="#1e293b" />
            <rect x="168" y="266" width="459" height="6" rx="2" fill={`url(#${uid}-hazard)`} filter={`url(#${uid}-shadowSoft)`} />
            <g filter={`url(#${uid}-shadowDeep)`}>
              <rect x="16" y="16" width="218" height="36" rx="8" fill="#0f172a" stroke="#334155" strokeWidth="1.5" />
              <rect x="19" y="19" width="212" height="30" rx="6" fill="none" stroke="#38bdf8" strokeOpacity="0.25" />
              <text x="125" y="34" textAnchor="middle" dominantBaseline="central" fontSize="11.5" fontWeight="700" fill="#38bdf8" fontFamily="monospace" filter={`url(#${uid}-glowBlue)`}>
                WEIGHBRIDGE: {metrics.gross.toLocaleString('en-IN')} KG
              </text>
            </g>
            <text x="320" y="320" textAnchor="middle" fontSize="10" fontWeight="700" fill="#475569">WEIGHBRIDGE DECK</text>
          </g>

          {/* 3. QC Lab Bay Post */}
          <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'qc_done' ? '' : 'qc_done')}>
            <title>Click to filter: QC Sampling & Testing</title>
            <rect x="557" y="28" width="7" height="247" fill={`url(#${uid}-tank3d)`} opacity="0.75" />
            <text x="560" y="320" textAnchor="middle" fontSize="10" fontWeight="700" fill="#475569">QC LAB BAY</text>
          </g>

          {/* 4. Hose, Pump & 3D Silo */}
          <path ref={hoseOuterRef} d="M582 222 C 625 222 630 250 676 250" fill="none" stroke="#475569" strokeWidth="9" strokeLinecap="round" opacity="0" filter={`url(#${uid}-shadowSoft)`} />
          <path ref={hoseInnerRef} d="M582 222 C 625 222 630 250 676 250" fill="none" stroke="#e2e8f0" strokeWidth="2" strokeDasharray="5 5" opacity="0" />
          <g>
            {Array.from({ length: 12 }).map((_, i) => (
              <circle key={i} ref={(el) => { particleRefs.current[i] = el; }} r={2.8} fill="#fffdf6" stroke="#94a3b8" strokeWidth="0.8" opacity="0" />
            ))}
          </g>

          <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'unloaded' ? '' : 'unloaded')} transform="translate(674, 232)" filter={`url(#${uid}-shadowSoft)`}>
            <title>Click to filter: Milk Unloading / Reception</title>
            <rect x="0" y="0" width="44" height="42" rx="7" fill="#334155" stroke="#1e293b" />
            <circle cx="22" cy="21" r="11" fill="#0f172a" />
            <g ref={impellerRef} transform="translate(22,21)">
              <line x1="-7" y1="0" x2="7" y2="0" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="0" y1="-7" x2="0" y2="7" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" />
            </g>
            <path d="M44 20 H98" stroke="#475569" strokeWidth="7" />
          </g>
          <g ref={flowMeterRef} opacity="0" filter={`url(#${uid}-shadowSoft)`}>
            <rect x="650" y="190" width="92" height="26" rx="8" fill="#ffffff" stroke="#cbd5e1" />
            <text x="696" y="203" dominantBaseline="central" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a">1,250 L/min</text>
          </g>

          {/* 3D Cylindrical Plant Silo */}
          <g className="tanker-flow-clickable" onClick={() => handleStageSelect(activeStageKey === 'unloaded' ? '' : 'unloaded')} filter={`url(#${uid}-shadowDeep)`}>
            <title>Click to filter: Milk Unloading / Reception</title>
            <ellipse cx="834" cy="276" rx="68" ry="8" fill="#0f172a" opacity="0.24" />
            <line x1="784" y1="254" x2="776" y2="275" stroke="#334155" strokeWidth="6" />
            <line x1="858" y1="254" x2="866" y2="275" stroke="#334155" strokeWidth="6" />
            <path d="M770 250 L872 250 L842 273 L800 273 Z" fill={`url(#${uid}-silo3d)`} stroke="#64748b" strokeWidth="1.2" />
            <rect x="768" y="76" width="106" height="176" rx="4" fill={`url(#${uid}-silo3d)`} stroke="#64748b" strokeWidth="1.2" />
            <path d="M768 78 Q821 36 874 78 Z" fill={`url(#${uid}-silo3d)`} stroke="#64748b" strokeWidth="1.2" />
            <rect x="810" y="32" width="22" height="17" rx="4" fill={`url(#${uid}-cab3d)`} />
            <g clipPath={`url(#${uid}-siloClip)`}>
              <rect ref={siloFillRef} x="774" y="254" width="94" height="0" fill={`url(#${uid}-milk3d)`} />
              <path ref={siloWaveRef} fill="#ffffff" />
            </g>
            <rect x="778" y="94" width="7" height="146" rx="3.5" fill="#0f172a" opacity="0.22" />
            <line x1="768" y1="134" x2="874" y2="134" stroke="#475569" strokeOpacity="0.45" />
            <line x1="768" y1="194" x2="874" y2="194" stroke="#475569" strokeOpacity="0.45" />
            <line x1="878" y1="88" x2="878" y2="252" stroke="#334155" strokeWidth="2.2" />
            <line x1="886" y1="88" x2="886" y2="252" stroke="#334155" strokeWidth="2.2" />
            <g stroke="#334155" strokeWidth="1.5">
              {[108, 128, 148, 168, 188, 208, 228].map((y) => (
                <line key={y} x1="878" y1={y} x2="886" y2={y} />
              ))}
            </g>
            <text x="821" y="320" textAnchor="middle" fontSize="10" fontWeight="700" fill="#475569" letterSpacing="1.2">SILO</text>
          </g>

          {/* 5. 3D Shaded 3-Compartment Tanker Truck with Aavin Logo */}
          <g ref={truckRef} transform="translate(175, 0)" filter={`url(#${uid}-shadowDeep)`} style={{ pointerEvents: 'none' }}>
            <ellipse cx="235" cy="274" rx="236" ry="8" fill="#0f172a" opacity="0.28" />
            <polygon points="8,171 -64,154 -64,190" fill={`url(#${uid}-headlight)`} />
            <rect x="108" y="88" width="7" height="44" rx="3" fill="#475569" />
            <rect x="14" y="232" width="444" height="12" rx="3" fill="#0f172a" />
            <rect x="6" y="214" width="12" height="24" rx="3" fill="#334155" />
            <rect x="5" y="164" width="7" height="14" rx="2" fill="#fef08a" filter={`url(#${uid}-glowBlue)`} />

            <path d="M16 164 Q16 130 38 126 L74 120 Q100 118 114 140 L120 232 L16 232 Z" fill={`url(#${uid}-cab3d)`} />
            <path d="M26 148 Q28 134 46 132 L72 129 Q88 129 98 148 L98 164 L26 164 Z" fill={`url(#${uid}-glass3d)`} />
            <path d="M32 142 L56 138" stroke="#ffffff" strokeWidth="2" opacity="0.7" strokeLinecap="round" />
            <rect x="62" y="194" width="18" height="3.5" rx="1.5" fill="#0f172a" opacity="0.45" />
            <rect x="16" y="214" width="104" height="18" fill="#0f172a" opacity="0.22" />

            <rect x="132" y="122" width="320" height="106" rx="22" fill={`url(#${uid}-tank3d)`} stroke="#64748b" strokeWidth="1.4" />
            <g clipPath={`url(#${uid}-tankClip)`}>
              <rect x="132" y="122" width="320" height="106" fill="#0f172a" opacity="0.06" />
              <rect ref={tankFillRef} x="132" y="152" width="320" height="82" fill={`url(#${uid}-milk3d)`} />
              <path ref={tankWaveRef} fill="#ffffff" />
              <rect x="132" y="210" width="320" height="18" fill="#0f172a" opacity="0.14" />
              <rect ref={scanRef} x="132" y="122" width="320" height="7" fill={`url(#${uid}-scan)`} opacity="0" filter={`url(#${uid}-glowBlue)`} />
            </g>
            <path d="M156 132 Q292 126 432 132" stroke="#ffffff" strokeWidth="3.5" fill="none" opacity="0.85" strokeLinecap="round" />
            <line x1="238" y1="123" x2="238" y2="227" stroke="#475569" strokeWidth="2.2" strokeDasharray="4 3" opacity="0.7" />
            <line x1="346" y1="123" x2="346" y2="227" stroke="#475569" strokeWidth="2.2" strokeDasharray="4 3" opacity="0.7" />
            <text x="185" y="216" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#334155">FC</text>
            <text x="292" y="216" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#334155">MC</text>
            <text x="398" y="216" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#334155">BC</text>
            {/* Aavin Logo on Center Compartment (MC) */}
            <image href={aavinLogo} x="255" y="149" width="74" height="42" preserveAspectRatio="xMidYMid meet" />

            {/* 3 Top Manhole Hatches -> CIP */}
            <g className="tanker-flow-clickable" style={{ pointerEvents: 'auto' }} onClick={() => handleStageSelect(activeStageKey === 'cip_done' ? '' : 'cip_done')}>
              <title>Click to filter: CIP - Cleaning In Place</title>
              <rect x="174" y="110" width="22" height="12" rx="3" fill={`url(#${uid}-tank3d)`} stroke="#64748b" />
              <rect x="281" y="110" width="22" height="12" rx="3" fill={`url(#${uid}-tank3d)`} stroke="#64748b" />
              <rect x="387" y="110" width="22" height="12" rx="3" fill={`url(#${uid}-tank3d)`} stroke="#64748b" />
            </g>

            <rect x="406" y="176" width="38" height="46" rx="6" fill="#1e293b" stroke="#0f172a" />
            <circle cx="425" cy="190" r="4" fill="#f59e0b" />
            <circle ref={pumpLedRef} cx="425" cy="206" r="4.5" fill="#94a3b8" />

            {/* CIP 3-Head Spray Jets */}
            <g ref={sprayRef} opacity="0" filter={`url(#${uid}-glowBlue)`}>
              {[185, 292, 398].map((cx, idx) => (
                <g key={cx} transform={`translate(${cx},110)`}>
                  <path d="M0 0 L-22 -36 M0 0 L0 -44 M0 0 L22 -36" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" />
                  <circle cy="-3" r="5" fill="#7dd3fc" />
                  {idx === 1 && <circle ref={cipRingRef} cy="-3" r="14" fill="none" stroke="#38bdf8" strokeWidth="2" strokeDasharray="5 5" />}
                </g>
              ))}
            </g>

            {/* QC Badges */}
            <g className="tanker-flow-clickable" style={{ pointerEvents: 'auto' }} onClick={() => handleStageSelect(activeStageKey === 'qc_done' ? '' : 'qc_done')} filter={`url(#${uid}-shadowSoft)`}>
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

            {/* Mudguards & 3D Recessed Alloy Wheels */}
            <path d="M28 232 Q50 210 72 232" fill="#0f172a" />
            <path d="M180 232 Q204 208 228 232" fill="#0f172a" />
            <path d="M362 232 Q386 208 410 232" fill="#0f172a" />
            <path d="M402 232 Q424 208 446 232" fill="#0f172a" />

            {[50, 204, 386, 424].map((wx, idx) => (
              <g key={wx} transform={`translate(${wx} 252)`}>
                <circle r="19" fill="#0f172a" />
                <circle r="15" fill="none" stroke="#334155" strokeWidth="2" />
                <g ref={(el) => { spinRefs.current[idx] = el; }}>
                  <circle r="11" fill={`url(#${uid}-wheelRim)`} />
                  <circle r="4" fill="#475569" />
                  <g stroke="#475569" strokeWidth="2.2">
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
          background: 'linear-gradient(90deg, var(--primary-light) 0%, #f4f9fe 100%)',
          border: '1px solid rgba(37, 139, 214, 0.22)',
          borderRadius: 10,
          padding: '9px 14px',
          boxShadow: '0 2px 8px rgba(37, 139, 214, 0.06)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <strong style={{ fontSize: '0.85rem', color: 'var(--primary-dark)' }}>
            {activeSpec ? (ta ? activeSpec.ta : activeSpec.en) : (ta ? 'அனைத்து ஆலை நிலைகள்' : 'All Plant Stages')}
          </strong>
          <span style={{ marginLeft: 8, fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {activeSpec
              ? (ta ? `${teamTa(activeSpec.team)} குழு கையாளுகிறது` : `Handled by ${activeSpec.teamLabel} Team`)
              : (ta ? 'வடிகட்ட கீழே உள்ள எந்த நிலையையும் கிளிக் செய்யவும்' : 'Click any station or stage below to filter')}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: '0.78rem', fontWeight: 600 }}>
          {(activeSpec
            ? ta
              ? activeSpec.stepsTa
              : activeSpec.stepsEn
            : [
                `✓ ${chips.exited?.count ?? 0} ${ta ? 'முடிந்தது' : 'Cleared'}`,
                `● ${inPlantCount} ${ta ? 'ஆலையில்' : 'In Plant'}`,
                `○ ${chips.on_the_way?.count ?? 0} ${ta ? 'வழியில்' : 'On the way'}`,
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
          {activeStageKey && (
            <button
              type="button"
              onClick={() => handleStageSelect('')}
              className="rp-chip"
              style={{
                padding: '3px 10px',
                fontSize: '0.75rem',
                fontWeight: 700,
                background: '#ffffff',
                borderColor: 'var(--primary)',
                color: 'var(--primary-dark)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="Exit stage filter and show all tankers"
            >
              <span>✕</span>
              <span>{lang === 'ta' ? 'வடிகட்டலை நீக்கு' : 'Clear Filter'}</span>
            </button>
          )}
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
                {ta ? `${teamTa(s.team)} குழு` : `${s.teamLabel} Team`}
              </span>
              <span className="tanker-flow-cnt">
                {count} {ta ? (count === 1 ? 'டேங்கர்' : 'டேங்கர்கள்') : (count === 1 ? 'tanker' : 'tankers')}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
