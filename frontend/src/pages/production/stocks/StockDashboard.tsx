import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api, { getApiErrorMessage } from '../../../lib/api';
import { formatNumber as n, ddmmyyyy } from '../../../lib/format';
import { StatCard } from '../../../components/StatCard';
import { ErrorBanner } from '../../../components/UiPrimitives';
import { inUnit, unitName, type DayProduct } from './types';

interface TrendDay { date: string; in_kg: number; out_kg: number; fat_kg: number; snf_kg: number }

function ChartCard({ title, empty, height = 240, children }: { title: string; empty: boolean; height?: number; children: React.ReactElement }) {
  return (
    <div className="card" style={{ padding: 14, minWidth: 0 }}>
      <strong>{title}</strong>
      {empty ? <p style={{ color: '#64748b', margin: '12px 0 0' }}>No stock to show.</p> : <div style={{ height, marginTop: 8 }}><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>}
    </div>
  );
}

/** The stock of the chosen date at a glance: totals, what is held of each product, and the last 14 days. */
export function StockDashboard({ date, products, version }: { date: string; products: DayProduct[]; version: number }) {
  const [trend, setTrend] = useState<TrendDay[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    api.get<TrendDay[]>('/mfg/stock-trend', { params: { date } })
      .then((r) => { if (live) { setTrend(r.data); setError(''); } })
      .catch((err) => { if (live) setError(getApiErrorMessage(err, 'Could not load the stock trend.')); });
    return () => { live = false; };
  }, [date, version]);
  // the KG, fat and SNF totals are of milk and products: not water (it has no stock), nor film and boards
  const sum = (f: (p: DayProduct) => number) => products.filter((p) => p.kind !== 'consumable' && p.code !== 'WATER').reduce((a, p) => a + f(p), 0);
  const held = products.filter((p) => inUnit(p.unit, p.closing) > 0.0005);
  const short = products.filter((p) => inUnit(p.unit, p.closing) < -0.0005 && p.code !== 'WATER');
  const bars = (counted: boolean) => held.filter((p) => (p.unit.toLowerCase() === 'nos') === counted)
    .map((p) => ({ name: p.name, qty: Math.round(inUnit(p.unit, p.closing) * 100) / 100, unit: unitName(p.unit) }))
    .sort((a, b) => b.qty - a.qty).slice(0, 12);
  const bulk = bars(false); const counted = bars(true);
  const days = trend.map((t) => ({ ...t, day: ddmmyyyy(t.date).slice(0, 5) }));
  const moved = days.some((t) => t.in_kg || t.out_kg); const solids = days.some((t) => t.fat_kg || t.snf_kg);
  const barChart = (data: typeof bulk) => (
    <BarChart data={data} layout="vertical" margin={{ left: 8, right: 24 }}>
      <CartesianGrid horizontal={false} stroke="#e2e8f0" />
      <XAxis type="number" tick={{ fontSize: 12 }} />
      <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 12 }} />
      <Tooltip formatter={(v, _k, item) => [`${n(Number(v), 1)} ${(item.payload as { unit: string }).unit}`, 'Stock']} />
      <Bar dataKey="qty" fill="#2a78d6" radius={[0, 4, 4, 0]} maxBarSize={18} />
    </BarChart>
  );
  return (
    <>
      {error && <ErrorBanner message={error} />}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 12 }}>
        <StatCard label="Milk and products (KG)" value={n(sum((p) => p.closing.kg), 0)} sub={`in ${n(sum((p) => p.in_kg), 0)} / out ${n(sum((p) => p.out_kg), 0)} today`} />
        <StatCard label="Fat KG" value={n(sum((p) => p.closing.fat), 1)} />
        <StatCard label="SNF KG" value={n(sum((p) => p.closing.snf), 1)} />
        <StatCard label="Packets and items (Nos)" value={n(products.reduce((a, p) => a + (p.unit.toLowerCase() === 'nos' ? p.closing.nos : 0), 0), 0)} />
        <StatCard label="Products in stock" value={String(held.length)} sub={`of ${products.length}`} />
        <StatCard label="Below zero" value={String(short.length)} valueTone={short.length ? 'negative' : undefined} sub={short.length ? short.map((p) => p.name).join(', ') : 'none'} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(440px, 100%), 1fr))', gap: 12, marginBottom: 16 }}>
        <ChartCard title="Stock by product (KG / Lit)" empty={!bulk.length} height={Math.max(200, bulk.length * 30)}>{barChart(bulk)}</ChartCard>
        {counted.length > 0 && <ChartCard title="Packets and items (Nos)" empty={false} height={Math.max(200, counted.length * 30)}>{barChart(counted)}</ChartCard>}
        <ChartCard title="In and out, last 14 days (KG)" empty={!moved}>
          <BarChart data={days}>
            <CartesianGrid vertical={false} stroke="#e2e8f0" /><XAxis dataKey="day" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={56} />
            <Tooltip formatter={(v) => `${n(Number(v), 0)} KG`} /><Legend />
            <Bar dataKey="in_kg" name="In" fill="#2a78d6" radius={[4, 4, 0, 0]} /><Bar dataKey="out_kg" name="Out" fill="#eb6834" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ChartCard>
        <ChartCard title="Fat and SNF held, last 14 days (KG)" empty={!solids}>
          <LineChart data={days}>
            <CartesianGrid vertical={false} stroke="#e2e8f0" /><XAxis dataKey="day" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={56} />
            <Tooltip formatter={(v) => `${n(Number(v), 1)} KG`} /><Legend />
            <Line dataKey="fat_kg" name="Fat" stroke="#eb6834" strokeWidth={2} dot={false} /><Line dataKey="snf_kg" name="SNF" stroke="#2a78d6" strokeWidth={2} dot={false} />
          </LineChart>
        </ChartCard>
      </div>
    </>
  );
}
