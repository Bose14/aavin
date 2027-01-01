import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatNumber as n, ddmmyyyy } from '../../../lib/format';
import { unitName } from './types';
import { COLUMNS, ts, type DashDay, type DashRow } from './dashboard';

function Chart({ title, children }: { title: string; children: React.ReactElement }) {
  return (
    <div style={{ minWidth: 0 }}>
      <strong style={{ fontSize: '0.9rem' }}>{title}</strong>
      <div style={{ height: 200, marginTop: 6 }}><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>
    </div>
  );
}

/** One product: how its opening became its closing, and its stock, sales and solids day by day. */
export function ProductDetail({ product, days }: { product: DashRow; days: DashDay[] }) {
  const unit = unitName(product.unit);
  const data = days.map((x) => ({ ...x, day: ddmmyyyy(x.date).slice(0, 5) }));
  const steps = COLUMNS.filter(([k]) => k === 'opening' || k === 'closing' || Math.abs(product.figures[k].qty) > 0.0005);
  const axes = <><CartesianGrid vertical={false} stroke="#e2e8f0" /><XAxis dataKey="day" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={56} /></>;
  return (
    <div className="card" style={{ padding: 14, marginTop: 12 }}>
      <strong style={{ fontSize: '1.05rem' }}>{product.name}</strong>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, margin: '10px 0 14px' }}>
        {steps.map(([k, label]) => (
          <div key={k} style={{ padding: '8px 12px', borderRadius: 8, background: k === 'closing' ? '#eff6ff' : '#f8fafc', border: '1px solid var(--border)' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{k === 'sales' || k === 'despatch' || k === 'used' ? '− ' : k === 'received' || k === 'made' || k === 'returned' ? '+ ' : ''}{label}</div>
            <strong>{n(product.figures[k].qty, 1)} {unit}</strong>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>TS {n(ts(product.figures[k]), 1)} KG</div>
          </div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: 16 }}>
        <Chart title={`Stock at the end of each day (${unit})`}>
          <LineChart data={data}>{axes}<Tooltip formatter={(v) => `${n(Number(v), 1)} ${unit}`} /><Line dataKey="stock" name="Stock" stroke="#2a78d6" strokeWidth={2} dot={false} /></LineChart>
        </Chart>
        {data.some((x) => x.sales) && (
          <Chart title={`Sales each day (${unit})`}>
            <BarChart data={data}>{axes}<Tooltip formatter={(v) => `${n(Number(v), 1)} ${unit}`} /><Bar dataKey="sales" name="Sold" fill="#2a78d6" radius={[4, 4, 0, 0]} maxBarSize={22} /></BarChart>
          </Chart>
        )}
        <Chart title="Fat and SNF held (KG)">
          <LineChart data={data}>{axes}<Tooltip formatter={(v) => `${n(Number(v), 1)} KG`} /><Legend /><Line dataKey="fat" name="Fat" stroke="#eb6834" strokeWidth={2} dot={false} /><Line dataKey="snf" name="SNF" stroke="#2a78d6" strokeWidth={2} dot={false} /></LineChart>
        </Chart>
      </div>
    </div>
  );
}
