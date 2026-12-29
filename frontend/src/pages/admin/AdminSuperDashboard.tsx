import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { useDateRange } from '../../lib/useDateRange';
import { DateRangeFields } from '../../components/DateRange';
import { StatCard } from '../../components/StatCard';
import { ChartCardShell } from '../../components/ChartPrimitives';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface Dairy {
  id: string; name: string; bmcs: number; users: number; signed_in_7d: number; milk_litres: number; utilisation: number;
  tanker_trips: number; vehicle_trips: number; paused: boolean;
}

const BLUE = '#2a78d6';
const ORANGE = '#eb6834';
const nf = (v: number) => formatNumber(v, 0);
/** One row of height per dairy, so names stay readable however many there are. */
const height = (n: number) => Math.max(180, n * 28 + 40);

export default function AdminSuperDashboard() {
  const dateRange = useDateRange({ by: 'month' });
  const { from, to } = dateRange.range;
  const [rows, setRows] = useState<Dairy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!from || !to || from > to) return;
    setLoading(true);
    try {
      setRows((await api.get<{ dairies: Dairy[] }>('/super/dairies', { params: { from, to } })).data.dairies);
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the dashboard.'));
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);

  const sum = (k: 'bmcs' | 'users' | 'milk_litres' | 'tanker_trips' | 'vehicle_trips' | 'signed_in_7d') => rows.reduce((t, r) => t + r[k], 0);
  const active = rows.filter((r) => !r.paused).length;
  const byMilk = [...rows].sort((a, b) => b.milk_litres - a.milk_litres);
  const byUse = [...rows].filter((r) => r.bmcs > 0).sort((a, b) => b.utilisation - a.utilisation);
  const chart = (data: Dairy[], key: keyof Dairy, color: string, unit: string, title: string, subtitle: string) => (
    <ChartCardShell title={title} subtitle={subtitle} isEmpty={!data.length} emptyMessage="No data for this period">
      <ResponsiveContainer width="100%" height={height(data.length)}>
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: 16 }}>
          <CartesianGrid horizontal={false} stroke="var(--border)" />
          <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v: number) => nf(v)} />
          <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 11 }} interval={0} />
          <Tooltip formatter={(v) => `${formatNumber(Number(v), unit === '%' ? 2 : 0)} ${unit}`} cursor={{ fill: 'rgba(100,116,139,0.08)' }} />
          <Bar dataKey={key} fill={color} radius={[0, 3, 3, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCardShell>
  );

  return (
    <Page>
      <PageHeader title="Dashboard" subtitle="How the dairies of the union are doing in the chosen period." />
      <div className="rf-bar"><DateRangeFields value={dateRange} /></div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading && <PageLoader />}
      {!loading && !error && (
        <>
          <div className="stats-grid stats-grid-row">
            <StatCard label="Dairies" value={nf(rows.length)} sub={`${nf(active)} active · ${nf(rows.length - active)} inactive`} />
            <StatCard label="Milk procured" value={`${nf(sum('milk_litres'))} L`} />
            <StatCard label="Tanker trips" value={nf(sum('tanker_trips'))} />
            <StatCard label="Vehicle trips" value={nf(sum('vehicle_trips'))} />
            <StatCard label="BMCs" value={nf(sum('bmcs'))} />
            <StatCard label="Active users" value={nf(sum('users'))} sub={`${nf(sum('signed_in_7d'))} signed in this week`} />
          </div>
          {chart(byMilk, 'milk_litres', BLUE, 'L', 'Milk procured by dairy', 'Litres collected at the BMCs in the period')}
          {chart(byUse, 'utilisation', ORANGE, '%', 'BMC utilisation by dairy', 'Milk collected against the BMCs\u2019 capacity')}
          {chart([...rows].sort((a, b) => b.tanker_trips - a.tanker_trips), 'tanker_trips', BLUE, 'trips', 'Tanker trips by dairy', 'Tankers that left the BMCs in the period')}
        </>
      )}
    </Page>
  );
}
