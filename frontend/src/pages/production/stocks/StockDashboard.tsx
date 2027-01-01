import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api, { getApiErrorMessage } from '../../../lib/api';
import { formatNumber as n, ddmmyyyy } from '../../../lib/format';
import { StatCard } from '../../../components/StatCard';
import { ErrorBanner } from '../../../components/UiPrimitives';
import { PageLoader } from '../../../components/LoadingSpinner';
import { DataTable } from '../../../components/DataTable';
import { unitName } from './types';
import { ProductDetail } from './ProductDetail';
import { COLUMNS, figureColumn, ts, moved, type Dashboard, type DashRow } from './dashboard';

const FAT = '#eb6834'; const SNF = '#2a78d6';
const daysBefore = (date: string, k: number) => new Date(Date.parse(`${date}T00:00:00Z`) - k * 86_400_000).toISOString().slice(0, 10);

function ChartCard({ title, height, children }: { title: string; height: number; children: React.ReactElement }) {
  return (
    <div className="card" style={{ padding: 14, minWidth: 0 }}>
      <strong>{title}</strong>
      <div style={{ height, marginTop: 8 }}><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>
    </div>
  );
}

const Heading = ({ children }: { children: React.ReactNode }) => <h3 style={{ margin: '20px 0 8px', fontSize: '1.05rem' }}>{children}</h3>;

/** Every product of a period: its stock, what was made, sold, sent and used, and its fat and SNF. */
export function StockDashboard({ date, version }: { date: string; version: number }) {
  const [from, setFrom] = useState(daysBefore(date, 13));
  const [d, setD] = useState<Dashboard | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState('');
  const start = from > date ? date : from;
  useEffect(() => {
    let live = true;
    setD(null);
    api.get<Dashboard>('/mfg/stock-dashboard', { params: { from: start, to: date } })
      .then((r) => { if (live) { setD(r.data); setError(''); } })
      .catch((err) => { if (live) setError(getApiErrorMessage(err, 'Could not load the dashboard.')); });
    return () => { live = false; };
  }, [start, date, version]);

  const picker = (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>From <input type="date" className="cell-input" style={{ width: 150 }} value={start} max={date} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
      <span>to <strong>{ddmmyyyy(date)}</strong> <span style={{ color: 'var(--text-muted)' }}>(the date at the top)</span></span>
    </div>
  );
  if (!d) return <>{picker}{error ? <ErrorBanner message={error} /> : <PageLoader />}</>;

  // packing film and boards are counted apart: they are not milk, so they have no fat or SNF
  const all = d.products.filter(moved);
  const products = all.filter((p) => p.kind !== 'consumable');
  const packing = all.filter((p) => p.kind === 'consumable');
  const total = (rows: DashRow[], f: (p: DashRow) => number) => rows.reduce((a, p) => a + f(p), 0);
  const inUnits = (rows: DashRow[], f: (p: DashRow) => number) => {
    const by = new Map<string, number>();
    for (const p of rows) if (Math.abs(f(p)) > 0.0005) by.set(unitName(p.unit), (by.get(unitName(p.unit)) ?? 0) + f(p));
    return [...by].map(([u, q]) => `${n(q, 0)} ${u}`).join(' · ') || '0';
  };
  const milk = d.products.find((p) => p.code === 'WHOLE_MILK');
  const short = all.filter((p) => p.figures.closing.qty < -0.0005);
  const sold = products.filter((p) => p.figures.sales.qty > 0.0005);
  const sent = products.filter((p) => p.figures.despatch.qty > 0.0005);
  const solids = products.filter((p) => ts(p.figures.closing) > 0.05).map((p) => ({ name: p.name, Fat: p.figures.closing.fat, SNF: p.figures.closing.snf })).sort((a, b) => b.Fat + b.SNF - a.Fat - a.SNF);
  const current = products.find((p) => p.id === selected) ?? sold[0] ?? products[0]; // opens on a product that was sold

  return (
    <>
      {picker}
      {error && <ErrorBanner message={error} />}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
        <StatCard label="Milk received" value={`${n(milk?.figures.received.qty ?? 0, 0)} Lit`} sub="whole milk, in this period" />
        <StatCard label="Sales" value={inUnits(sold, (p) => p.figures.sales.qty)} sub={`TS ${n(total(products, (p) => ts(p.figures.sales)), 1)} KG`} />
        <StatCard label="Sent to other unions" value={inUnits(sent, (p) => p.figures.despatch.qty)} sub={`TS ${n(total(products, (p) => ts(p.figures.despatch)), 1)} KG`} />
        <StatCard label="Total solids in stock" value={`${n(total(products, (p) => ts(p.figures.closing)), 1)} KG`} sub={`Fat ${n(total(products, (p) => p.figures.closing.fat), 1)} · SNF ${n(total(products, (p) => p.figures.closing.snf), 1)}`} />
        <StatCard label="Stock below zero" value={String(short.length)} valueTone={short.length ? 'negative' : undefined} sub={short.length ? short.map((p) => p.name).join(', ') : 'none'} />
      </div>

      <Heading>Stock of each product <span style={{ fontWeight: 400, fontSize: '0.85rem', color: 'var(--text-muted)' }}>(click one for its details)</span></Heading>
      {products.length === 0 ? <p style={{ color: 'var(--text-muted)' }}>No stock or movement in this period.</p> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
          {products.map((p) => (
            <button key={p.id} type="button" className="card" aria-pressed={current?.id === p.id} onClick={() => setSelected(p.id)}
              style={{ padding: 12, textAlign: 'left', cursor: 'pointer', border: current?.id === p.id ? '2px solid var(--primary)' : undefined }}>
              <div style={{ fontWeight: 600 }}>{p.name}</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 800, color: p.figures.closing.qty < -0.0005 ? '#b91c1c' : 'var(--primary)' }}>{n(p.figures.closing.qty, 0)} <span style={{ fontSize: '0.9rem' }}>{unitName(p.unit)}</span></div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Fat {n(p.figures.closing.fat, 1)} · SNF {n(p.figures.closing.snf, 1)} KG</div>
              <div style={{ fontSize: '0.8rem', marginTop: 4 }}>Sold <strong>{n(p.figures.sales.qty, 0)}</strong> · Made <strong>{n(p.figures.made.qty, 0)}</strong></div>
            </button>
          ))}
        </div>
      )}

      {current && <ProductDetail product={current} days={d.days.filter((x) => x.product_id === current.id)} />}

      <Heading>Product-wise sales</Heading>
      <DataTable rows={sold} getRowKey={(p) => String(p.id)} searchable={false} paginate={false} dense showTotalsRow emptyMessage="Nothing was sold in this period."
        columns={[
          { key: 'name', header: 'Product', render: (p: DashRow) => p.name, sortValue: (p: DashRow) => p.name, footerCell: <strong>Total</strong> },
          { key: 'qty', header: 'Quantity sold', align: 'right', render: (p: DashRow) => `${n(p.figures.sales.qty, 1)} ${unitName(p.unit)}`, sortValue: (p: DashRow) => p.figures.sales.qty },
          figureColumn('fat', 'Fat KG', sold, (p) => p.figures.sales.fat),
          figureColumn('snf', 'SNF KG', sold, (p) => p.figures.sales.snf),
          figureColumn('ts', 'Total solids KG', sold, (p) => ts(p.figures.sales)),
        ]} />

      <Heading>Solids by product</Heading>
      {solids.length > 0 && (
        <ChartCard title="Fat and SNF in stock (KG)" height={Math.max(180, solids.length * 34)}>
          <BarChart data={solids} layout="vertical" margin={{ left: 8, right: 24 }}>
            <CartesianGrid horizontal={false} stroke="#e2e8f0" /><XAxis type="number" tick={{ fontSize: 12 }} /><YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 12 }} />
            <Tooltip formatter={(v) => `${n(Number(v), 1)} KG`} /><Legend />
            <Bar dataKey="Fat" stackId="s" fill={FAT} maxBarSize={18} /><Bar dataKey="SNF" stackId="s" fill={SNF} radius={[0, 4, 4, 0]} maxBarSize={18} />
          </BarChart>
        </ChartCard>
      )}
      <div style={{ marginTop: 10 }}>
        <DataTable rows={products} getRowKey={(p) => String(p.id)} searchable={false} paginate={false} dense showTotalsRow emptyMessage="No stock in this period."
          columns={[
            { key: 'name', header: 'Product', render: (p: DashRow) => p.name, sortValue: (p: DashRow) => p.name, footerCell: <strong>Total</strong> },
            figureColumn('ots', 'Opening TS', products, (p) => ts(p.figures.opening)),
            figureColumn('mts', 'Made / received TS', products, (p) => ts(p.figures.made) + ts(p.figures.received) + ts(p.figures.returned)),
            figureColumn('sts', 'Sold / sent TS', products, (p) => ts(p.figures.sales) + ts(p.figures.despatch)),
            figureColumn('uts', 'Used TS', products, (p) => ts(p.figures.used)),
            figureColumn('fat', 'Closing Fat', products, (p) => p.figures.closing.fat),
            figureColumn('snf', 'Closing SNF', products, (p) => p.figures.closing.snf),
            figureColumn('cts', 'Closing TS', products, (p) => ts(p.figures.closing)),
          ]} />
      </div>

      <Heading>All movements (each product in its own unit)</Heading>
      <DataTable rows={all} getRowKey={(p) => String(p.id)} searchable={false} paginate={false} dense emptyMessage="No stock or movement in this period."
        columns={[
          { key: 'name', header: 'Product', render: (p: DashRow) => `${p.name} (${unitName(p.unit)})`, sortValue: (p: DashRow) => p.name },
          ...COLUMNS.map(([k, label]) => ({ key: k, header: label, align: 'right' as const, render: (p: DashRow) => (Math.abs(p.figures[k].qty) > 0.0005 ? n(p.figures[k].qty, 1) : '-'), sortValue: (p: DashRow) => p.figures[k].qty })),
        ]} />

      {packing.length > 0 && (
        <>
          <Heading>Packing material</Heading>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
            {packing.map((p) => <StatCard key={p.id} label={p.name} value={`${n(p.figures.closing.qty, 1)} ${unitName(p.unit)}`} sub={`used ${n(p.figures.used.qty, 1)} · received ${n(p.figures.received.qty, 1)}`} valueTone={p.figures.closing.qty < -0.0005 ? 'negative' : undefined} />)}
          </div>
        </>
      )}
    </>
  );
}
