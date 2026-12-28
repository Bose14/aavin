import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { cachedGet } from '../../lib/cachedGet';
import { getApiErrorMessage } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { useDateRange } from '../../lib/useDateRange';
import { spanDays } from '../../lib/reportPeriods';
import { DateRangeFields } from '../../components/DateRange';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import { ChartCardShell } from '../../components/ChartPrimitives';

interface Row {
  id: string; name: string; litres: number; utilisation: number; inv_qty: number; diff_qty: number; diff_fat_kg: number; diff_snf_kg: number;
  qty_pct: number | null; fat_pct: number | null; snf_pct: number | null; loss_bmcs: number;
}
interface Data { dairies: Row[]; trend: Array<{ month: string; litres: Record<string, number> }> }

/** Fixed order, so a dairy keeps its colour. */
const COLOURS = ['#2a78d6', '#eb6834', '#1f9e75', '#8a63d2', '#c9971c', '#d6568a', '#4b5563', '#0f9bb5'];
const num = (key: keyof Row, header: string, dp = 0, loss = false): DataColumn<Row> => ({
  key, header, align: 'right', sortValue: (r) => Number(r[key] ?? 0),
  render: (r) => (r[key] == null ? '—' : <span style={{ color: loss && Number(r[key]) < 0 ? 'var(--danger)' : undefined }}>{formatNumber(Number(r[key]), dp)}</span>),
});
const COLUMNS: DataColumn<Row>[] = [
  { key: 'name', header: 'Dairy', sortValue: (r) => r.name, render: (r) => <strong>{r.name}</strong> },
  num('litres', 'Milk (L)'), num('utilisation', 'BMC use %', 2),
  num('diff_qty', 'Qty diff (L)', 0, true), num('qty_pct', 'Qty %', 2, true),
  num('diff_fat_kg', 'Fat diff (kg)', 2, true), num('fat_pct', 'Fat %', 2, true),
  num('diff_snf_kg', 'SNF diff (kg)', 2, true), num('snf_pct', 'SNF %', 2, true),
  num('loss_bmcs', 'BMCs in loss'),
];

export default function AdminSuperCompare() {
  const dateRange = useDateRange({ by: 'month' });
  const { from, to } = dateRange.range;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const tooLong = !!from && !!to && spanDays(from, to) > 31;

  const load = useCallback(async () => {
    setData(null);
    setError('');
    if (!from || !to || from > to || tooLong) return;
    try {
      setData((await cachedGet<Data>('/super/compare', { from, to })).data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the comparison.'));
    }
  }, [from, to, tooLong]);
  useEffect(() => { void load(); }, [load]);

  const trend = data?.trend.map((m) => ({ month: m.month, ...m.litres })) ?? [];
  return (
    <Page>
      <PageHeader title="Dairy Comparison" subtitle="Milk, BMC use and invoice against acknowledgement for each dairy, side by side." />
      <div className="rf-bar"><DateRangeFields value={dateRange} /></div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {tooLong && <p style={{ color: 'var(--text-muted)' }}>Choose a date or a month (31 days at most).</p>}
      {!data && !error && !tooLong && <PageLoader />}
      {data && (
        <>
          <DataTable rows={data.dairies} columns={COLUMNS} getRowKey={(r) => r.id} paginate={false} dense searchable={false} />
          <ChartCardShell title="Milk by month" subtitle="Portal milk in litres, six months up to the chosen date" isEmpty={false} emptyMessage="">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={trend} barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} width={80} tickFormatter={(v: number) => formatNumber(v, 0)} />
                <Tooltip formatter={(v) => `${formatNumber(Number(v), 0)} L`} />
                <Legend />
                {data.dairies.map((d, i) => <Bar key={d.id} dataKey={d.id} name={d.name} fill={COLOURS[i % COLOURS.length]} radius={[4, 4, 0, 0]} />)}
              </BarChart>
            </ResponsiveContainer>
          </ChartCardShell>
        </>
      )}
    </Page>
  );
}
