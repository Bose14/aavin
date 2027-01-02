import { useState } from 'react';
import { formatNumber as n } from '../../../lib/format';
import { unitName } from './types';
import type { DashDay, DashRow } from './dashboard';

const GROUPS = [['all', 'All'], ['bulk', 'Milk and bulk'], ['packed', 'Packed']] as const;
type Group = (typeof GROUPS)[number][0];

/** Every product as a small tank: how full it is against the most it held in the period. */
export function ProductList({ products, days, selected, onSelect }: { products: DashRow[]; days: DashDay[]; selected: number | undefined; onSelect: (id: number) => void }) {
  const [group, setGroup] = useState<Group>('all');
  const [query, setQuery] = useState('');
  const shown = products.filter((p) => (group === 'all' || (p.kind === 'finished') === (group === 'packed')) && p.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <section className="sd-panel sd-list" aria-label="Products">
      <input type="search" className="sd-search" placeholder="Find a product" aria-label="Find a product" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="sd-seg" role="group" aria-label="Kind of product">
        {GROUPS.map(([k, label]) => <button key={k} type="button" aria-pressed={group === k} onClick={() => setGroup(k)}>{label}</button>)}
      </div>
      <ul>
        {shown.map((p) => {
          const held = p.figures.closing.qty;
          const peak = Math.max(...days.filter((d) => d.product_id === p.id).map((d) => d.stock), held, 0);
          const level = peak > 0 ? Math.max(0, Math.min(100, (held / peak) * 100)) : 0;
          const low = held < -0.0005;
          return (
            <li key={p.id}>
              <button type="button" className={`sd-item${low ? ' sd-item--low' : ''}`} aria-pressed={selected === p.id} onClick={() => onSelect(p.id)}>
                <span className="sd-tank" aria-hidden="true"><span style={{ height: `${level}%` }} /></span>
                <span className="sd-item-name"><b>{p.name}</b><span>{low ? 'Below zero, check entries' : p.figures.sales.qty > 0.0005 ? `Sold ${n(p.figures.sales.qty, 0)}` : 'No sales'}</span></span>
                <span className="sd-item-qty"><b>{n(held, 0)}</b><span>{unitName(p.unit)}</span></span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="sd-empty">No product matches.</li>}
      </ul>
    </section>
  );
}
