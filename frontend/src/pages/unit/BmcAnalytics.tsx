import { useNavigate } from 'react-router-dom';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, getLocalTodayIso } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import { CHART_COLORS } from '../../lib/chartTheme';
import { ErrorBanner } from '../../components/UiPrimitives';
import { Page, PageHeader } from '../../components/PageLayout';
import { StatCard } from '../../components/StatCard';
import {
  PERIOD_LABELS, alignPeriods, changeLabel, defaultCompare, periodRange,
  type DayPoint, type Metric, type PeriodKey,
} from '../../lib/analyticsPeriods';

interface Totals { cans: number; litres: number; avg_fat: number; avg_snf: number }
interface Result { from: string; to: string; days: DayPoint[]; totals: Totals }
interface BmcOption { id: string; name: string; bmc_code?: string | null; code_no?: number | null }

const METRICS: Array<{ key: Metric; label: string; unit: string }> = [
  { key: 'litres', label: 'Litres', unit: 'L' },
  { key: 'cans', label: 'Cans', unit: '' },
  { key: 'avg_fat', label: 'Fat %', unit: '%' },
  { key: 'avg_snf', label: 'SNF %', unit: '%' },
];
const PERIODS = Object.keys(PERIOD_LABELS) as PeriodKey[];
const nf = (v: number, d = 0) => v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const EMPTY: Totals = { cans: 0, litres: 0, avg_fat: 0, avg_snf: 0 };

async function fetchPeriod(key: PeriodKey, bmcId: string): Promise<Result> {
  const { from, to } = periodRange(key, getLocalTodayIso());
  const r = await api.get<{ days: Array<DayPoint & { litres: number }>; totals: Totals | null }>('/portal-sync/analytics', { params: { from, to, bmc_id: bmcId || undefined } });
  return { from, to, days: r.data.days ?? [], totals: r.data.totals ?? EMPTY };
}

/** Milk collected, cans, fat and SNF for a chosen period, set against another period (week or month). */
export default function BmcAnalytics() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const isAdmin = profile?.role === 'admin';
  const [periodA, setPeriodA] = useState<PeriodKey>('this_month');
  const [periodB, setPeriodB] = useState<PeriodKey>('last_month');
  const [bmcId, setBmcId] = useState('');
  const [bmcs, setBmcs] = useState<BmcOption[]>([]);
  const [metric, setMetric] = useState<Metric>('litres');
  const [kind, setKind] = useState<'line' | 'bar'>('line');
  const [a, setA] = useState<Result | null>(null);
  const [b, setB] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { if (isAdmin) api.get<BmcOption[]>('/bmcs').then((r) => setBmcs(r.data)).catch(() => undefined); }, [isAdmin]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [ra, rb] = await Promise.all([fetchPeriod(periodA, bmcId), fetchPeriod(periodB, bmcId)]);
      setA(ra); setB(rb);
    } catch (err) { setError(getApiErrorMessage(err, 'Could not load analytics.')); } finally { setLoading(false); }
  }, [periodA, periodB, bmcId]);
  useEffect(() => { void load(); }, [load]);

  const chosen = METRICS.find((m) => m.key === metric)!;
  const data = useMemo(() => (a && b ? alignPeriods(a, b, metric) : []), [a, b, metric]);
  const nameA = PERIOD_LABELS[periodA]; const nameB = PERIOD_LABELS[periodB];
  const ta = a?.totals ?? EMPTY; const tb = b?.totals ?? EMPTY;
  const unitHeading = isAdmin ? 'BMC Analytics' : `${profile?.bmcs?.name ?? 'BMC'} Analytics`;
  const hasData = (a?.days.length ?? 0) + (b?.days.length ?? 0) > 0;

  const label = (v: number | null) => (v == null ? '-' : `${nf(v, metric === 'litres' || metric === 'cans' ? 0 : 2)} ${chosen.unit}`.trim());
  const tip = ({ active, payload }: { active?: boolean; payload?: Array<{ payload: { day: number; dateA: string | null; dateB: string | null; a: number | null; b: number | null } }> }) => {
    if (!active || !payload?.length) return null;
    const p = payload[0].payload;
    return (
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px', fontSize: '0.8rem' }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>Day {p.day}</div>
        <div style={{ color: CHART_COLORS.primary }}>{nameA}{p.dateA ? ` (${formatDateDDMMYYYY(p.dateA)})` : ''}: <strong>{label(p.a)}</strong></div>
        <div style={{ color: CHART_COLORS.amber }}>{nameB}{p.dateB ? ` (${formatDateDDMMYYYY(p.dateB)})` : ''}: <strong>{label(p.b)}</strong></div>
      </div>
    );
  };
  const axis = { stroke: CHART_COLORS.axis, fontSize: 12 };

  return (
    <Page>
      <PageHeader title={unitHeading} subtitle={a ? `${nameA}: ${formatDateDDMMYYYY(a.from)} to ${formatDateDDMMYYYY(a.to)} · ${nameB}: ${formatDateDTo(b)}` : 'Milk collected, from the synced portal data'}>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          {isAdmin && (
            <select value={bmcId} onChange={(e) => setBmcId(e.target.value)} aria-label="BMC" style={{ height: 34 }}>
              <option value="">All BMCs</option>
              {bmcs.filter((x) => x.code_no != null).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.bmc_code})</option>)}
            </select>
          )}
          <select value={periodA} onChange={(e) => { const k = e.target.value as PeriodKey; setPeriodA(k); setPeriodB(defaultCompare(k)); }} aria-label="Period" style={{ height: 34 }}>
            {PERIODS.map((k) => <option key={k} value={k}>{PERIOD_LABELS[k]}</option>)}
          </select>
          <span style={{ color: '#64748b', fontSize: '0.8rem' }}>compare with</span>
          <select value={periodB} onChange={(e) => setPeriodB(e.target.value as PeriodKey)} aria-label="Compare with" style={{ height: 34 }}>
            {PERIODS.filter((k) => k !== periodA).map((k) => <option key={k} value={k}>{PERIOD_LABELS[k]}</option>)}
          </select>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void load()} disabled={loading} style={{ height: 34, padding: '0 14px' }}>{loading ? 'Loading…' : 'Refresh'}</button>
          {!isAdmin && <button type="button" className="btn-secondary btn-sm" onClick={() => navigate('/bmc/dispatch-analytics')} style={{ height: 34, padding: '0 14px' }}>Dispatch analytics</button>}
        </div>
      </PageHeader>

      {error && <ErrorBanner message={error} onRetry={load} />}

      <div className="stats-grid motion-stagger">
        <StatCard label="Total Cans" value={nf(ta.cans)} sub={changeLabel(ta.cans, tb.cans, nameB) ?? `${nameB}: ${nf(tb.cans)}`} />
        <StatCard label="Total Litres" value={nf(ta.litres, 1)} sub={changeLabel(ta.litres, tb.litres, nameB) ?? `${nameB}: ${nf(tb.litres, 1)}`} />
        <StatCard label="Avg Fat" value={`${nf(ta.avg_fat, 2)}%`} sub={changeLabel(ta.avg_fat, tb.avg_fat, nameB, true) ?? `${nameB}: ${nf(tb.avg_fat, 2)}%`} />
        <StatCard label="Avg SNF" value={`${nf(ta.avg_snf, 2)}%`} sub={changeLabel(ta.avg_snf, tb.avg_snf, nameB, true) ?? `${nameB}: ${nf(tb.avg_snf, 2)}%`} />
      </div>

      <div className="card" style={{ padding: '1rem 1.25rem', marginTop: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
          <h3 style={{ margin: 0 }}>{chosen.label}: {nameA} vs {nameB}</h3>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div className="lang-toggle" role="group" aria-label="Measure">
              {METRICS.map((m) => <button key={m.key} type="button" className={`lang-btn ${metric === m.key ? 'active' : ''}`} onClick={() => setMetric(m.key)}>{m.label}</button>)}
            </div>
            <div className="lang-toggle" role="group" aria-label="Chart type">
              {(['line', 'bar'] as const).map((k) => <button key={k} type="button" className={`lang-btn ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{k === 'line' ? 'Line' : 'Bar'}</button>)}
            </div>
          </div>
        </div>
        {!loading && !hasData ? (
          <p style={{ color: '#64748b', padding: '2rem 0', textAlign: 'center' }}>No milk synced for these periods yet. An admin can sync the dates from the BMC Abstract Report.</p>
        ) : (
          <div style={{ width: '100%', height: 360 }}>
            <ResponsiveContainer>
              {kind === 'line' ? (
                <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
                  <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="day" {...axis} label={{ value: 'Day', position: 'insideBottom', offset: -2, fontSize: 12, fill: '#64748b' }} />
                  <YAxis {...axis} domain={metric === 'avg_fat' || metric === 'avg_snf' ? ['auto', 'auto'] : [0, 'auto']} />
                  <Tooltip content={tip as never} />
                  <Legend />
                  <Line type="monotone" dataKey="a" name={nameA} stroke={CHART_COLORS.primary} strokeWidth={2.5} dot={{ r: 3 }} connectNulls={false} />
                  <Line type="monotone" dataKey="b" name={nameB} stroke={CHART_COLORS.amber} strokeWidth={2.5} dot={{ r: 3 }} strokeDasharray="5 4" connectNulls={false} />
                </LineChart>
              ) : (
                <BarChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
                  <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="day" {...axis} label={{ value: 'Day', position: 'insideBottom', offset: -2, fontSize: 12, fill: '#64748b' }} />
                  <YAxis {...axis} domain={metric === 'avg_fat' || metric === 'avg_snf' ? ['auto', 'auto'] : [0, 'auto']} />
                  <Tooltip content={tip as never} cursor={{ fill: CHART_COLORS.cursor }} />
                  <Legend />
                  <Bar dataKey="a" name={nameA} fill={CHART_COLORS.primary} radius={[3, 3, 0, 0]} />
                  <Bar dataKey="b" name={nameB} fill={CHART_COLORS.amber} radius={[3, 3, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </Page>
  );
}

function formatDateDTo(r: Result | null): string { return r ? `${formatDateDDMMYYYY(r.from)} to ${formatDateDDMMYYYY(r.to)}` : ''; }
