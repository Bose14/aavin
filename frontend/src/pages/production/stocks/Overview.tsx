import { formatNumber as n } from '../../../lib/format';
import { unitName } from './types';
import { FAT, SNF, ts, type DashDay, type DashRow } from './dashboard';

/** A tiny day-by-day column strip under a headline figure. */
function Spark({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(...values, 0);
  return (
    <div className="sd-spark" role="img" aria-label={label}>
      {values.map((v, i) => <span key={i} style={{ height: `${max > 0 ? Math.max(6, (Math.max(v, 0) / max) * 100) : 6}%` }} />)}
    </div>
  );
}

const byDate = (days: DashDay[], f: (d: DashDay) => number) => {
  const m = new Map<string, number>();
  for (const d of days) m.set(d.date, (m.get(d.date) ?? 0) + f(d));
  return [...m.values()];
};

/** "1,200 Lit" per unit: litres, packets and kilos are never added together. */
export function perUnit(rows: DashRow[], f: (p: DashRow) => number): string[] {
  const by = new Map<string, number>();
  for (const p of rows) if (Math.abs(f(p)) > 0.0005) by.set(unitName(p.unit), (by.get(unitName(p.unit)) ?? 0) + f(p));
  return [...by].map(([u, q]) => `${n(q, 0)} ${u}`);
}

/** The period at a glance: the solids held now, and the three flows day by day. */
export function Overview({ products, days, milkId }: { products: DashRow[]; days: DashDay[]; milkId: number | undefined }) {
  const ids = new Set(products.map((p) => p.id));
  const own = days.filter((d) => ids.has(d.product_id));
  const sum = (f: (p: DashRow) => number) => products.reduce((a, p) => a + f(p), 0);
  const fat = sum((p) => p.figures.closing.fat); const snf = sum((p) => p.figures.closing.snf);
  const milk = products.find((p) => p.id === milkId);
  const sales = perUnit(products, (p) => p.figures.sales.qty);
  const sent = perUnit(products, (p) => p.figures.despatch.qty);
  const flows = [
    { title: 'Milk received', value: [`${n(milk?.figures.received.qty ?? 0, 0)} Lit`], note: 'Whole milk into the dairy', series: byDate(own.filter((d) => d.product_id === milkId), (d) => d.received) },
    { title: 'Sold', value: sales.length ? sales : ['0'], note: `${n(sum((p) => ts(p.figures.sales)), 0)} KG total solids`, series: byDate(own, (d) => d.sold_ts) },
    { title: 'Sent to other unions', value: sent.length ? sent : ['0'], note: `${n(sum((p) => ts(p.figures.despatch)), 0)} KG total solids`, series: byDate(own, (d) => d.sent_ts) },
  ];
  return (
    <section className="sd-hero" aria-label="Summary">
      <div className="sd-hero-main">
        <h3>Total solids in stock</h3>
        <p className="sd-big">{n(fat + snf, 0)} <small>KG</small></p>
        <div className="sd-split" aria-hidden="true"><span style={{ flex: Math.max(fat, 0), background: FAT }} /><span style={{ flex: Math.max(snf, 0), background: SNF }} /></div>
        <p className="sd-key"><i style={{ background: FAT }} />Fat <b>{n(fat, 1)}</b><i style={{ background: SNF }} />SNF <b>{n(snf, 1)}</b></p>
      </div>
      {flows.map((f) => (
        <div key={f.title} className="sd-flow">
          <h3>{f.title}</h3>
          <div className="sd-value">{f.value.map((v) => <p key={v}>{v}</p>)}</div>
          <p className="sd-note">{f.note}</p>
          <Spark values={f.series} label={`${f.title}, day by day`} />
        </div>
      ))}
    </section>
  );
}
