import { useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatNumber as n, ddmmyyyy } from '../../../lib/format';
import { unitName } from './types';
import { COLUMNS, FAT, SNF, INK, ts, type DashDay, type DashRow } from './dashboard';

const VIEWS = [['flow', 'Opening to closing'], ['stock', 'Stock'], ['sales', 'Sales'], ['solids', 'Fat and SNF']] as const;
type View = (typeof VIEWS)[number][0];
const LEAVES = new Set(['sales', 'despatch', 'used']);

/** The steps from opening to closing as floating columns. */
function steps(p: DashRow) {
  let level = 0;
  return COLUMNS.filter(([k]) => k === 'opening' || k === 'closing' || Math.abs(p.figures[k].qty) > 0.0005).map(([k, label]) => {
    const qty = p.figures[k].qty;
    const change = LEAVES.has(k) ? -qty : qty;
    const end = k === 'opening' || k === 'closing' ? qty : level + change;
    const range: [number, number] = k === 'opening' || k === 'closing' ? [0, qty] : [Math.min(level, end), Math.max(level, end)]; // low first, so the figure sits above the column
    level = end;
    return { label: k === 'other' ? 'Count diff.' : label, range, change: k === 'opening' || k === 'closing' ? qty : change, total: k === 'opening' || k === 'closing' };
  });
}

/** One product: where its stock came from and went, and day by day. */
export function ProductDetail({ product, days }: { product: DashRow; days: DashDay[] }) {
  const [view, setView] = useState<View>('flow');
  const unit = unitName(product.unit);
  const data = days.map((x) => ({ ...x, day: ddmmyyyy(x.date).slice(0, 5) }));
  const close = product.figures.closing;
  const axes = <><CartesianGrid vertical={false} stroke="#edf1f5" /><XAxis dataKey="day" tick={{ fontSize: 11 }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} minTickGap={16} /><YAxis tick={{ fontSize: 11 }} width={58} tickLine={false} axisLine={false} tickFormatter={(v: number) => n(v, 0)} /></>;
  const soldAny = data.some((x) => x.sales);
  return (
    <section className="sd-panel sd-detail" aria-label={product.name}>
      <header>
        <div>
          <h3>{product.name}</h3>
          <p className="sd-big sd-big--ink">{n(close.qty, 0)} <small>{unit} in stock</small></p>
        </div>
        <dl className="sd-facts">
          <div><dt><i style={{ background: FAT }} />Fat</dt><dd>{n(close.fat, 1)} KG</dd></div>
          <div><dt><i style={{ background: SNF }} />SNF</dt><dd>{n(close.snf, 1)} KG</dd></div>
          <div><dt>Total solids</dt><dd>{n(ts(close), 1)} KG</dd></div>
        </dl>
      </header>
      <div className="sd-seg" role="group" aria-label="What the chart shows">
        {VIEWS.map(([k, label]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}>{label}</button>)}
      </div>
      <div className="sd-chart">
        {view === 'sales' && !soldAny ? <p className="sd-empty">No sales of {product.name} in this period.</p> : (
          <ResponsiveContainer width="100%" height="100%">
            {view === 'flow' ? (
              <BarChart data={steps(product)} margin={{ top: 22, right: 8 }}>
                <CartesianGrid vertical={false} stroke="#edf1f5" /><XAxis dataKey="label" tick={{ fontSize: 12 }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} interval={0} /><YAxis tick={{ fontSize: 11 }} width={58} tickLine={false} axisLine={false} tickFormatter={(v: number) => n(v, 0)} />
                <Tooltip cursor={{ fill: '#f1f5f9' }} formatter={(_v, _k, item) => [`${n((item.payload as { change: number }).change, 1)} ${unit}`, 'Quantity']} />
                <Bar dataKey="range" radius={4} maxBarSize={64} isAnimationActive={false}>
                  {steps(product).map((s) => <Cell key={s.label} fill={s.total ? INK : s.change >= 0 ? '#3f8f2a' : '#d1603d'} />)}
                  <LabelList dataKey="change" position="top" fontSize={11} formatter={(v) => `${Number(v) > 0 ? '' : Number(v) < 0 ? '−' : ''}${n(Math.abs(Number(v)), 0)}`} />
                </Bar>
              </BarChart>
            ) : view === 'stock' ? (
              <AreaChart data={data}>{axes}<Tooltip formatter={(v) => [`${n(Number(v), 1)} ${unit}`, 'Stock']} /><Area dataKey="stock" stroke={SNF} strokeWidth={2} fill={SNF} fillOpacity={0.12} /></AreaChart>
            ) : view === 'sales' ? (
              <BarChart data={data}>{axes}<Tooltip cursor={{ fill: '#f1f5f9' }} formatter={(v) => [`${n(Number(v), 1)} ${unit}`, 'Sold']} /><Bar dataKey="sales" fill={SNF} radius={[4, 4, 0, 0]} maxBarSize={28} /></BarChart>
            ) : (
              <AreaChart data={data}>{axes}<Tooltip formatter={(v, k) => [`${n(Number(v), 1)} KG`, String(k)]} /><Area dataKey="fat" name="Fat" stackId="s" stroke={FAT} strokeWidth={2} fill={FAT} fillOpacity={0.35} /><Area dataKey="snf" name="SNF" stackId="s" stroke={SNF} strokeWidth={2} fill={SNF} fillOpacity={0.25} /></AreaChart>
            )}
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}
