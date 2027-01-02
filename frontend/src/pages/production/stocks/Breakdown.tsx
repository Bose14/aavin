import { useState } from 'react';
import { formatNumber as n } from '../../../lib/format';
import { DataTable, type DataColumn } from '../../../components/DataTable';
import { unitName } from './types';
import { COLUMNS, FAT, SNF, ts, type DashRow } from './dashboard';

interface Bar { id: number; name: string; value: string; parts: Array<[number, string]>; total: number }

/** Ranked horizontal bars: longest first, the figure written beside each. */
function Ranking({ title, note, bars, empty }: { title: string; note: string; bars: Bar[]; empty: string }) {
  const max = Math.max(...bars.map((b) => b.total), 0);
  return (
    <section className="sd-panel">
      <h3>{title}</h3>
      <p className="sd-note">{note}</p>
      {bars.length === 0 ? <p className="sd-empty">{empty}</p> : (
        <ol className="sd-rank">
          {[...bars].sort((a, b) => b.total - a.total).map((b) => (
            <li key={b.id}>
              <span>{b.name}</span><b>{b.value}</b>
              <div aria-hidden="true">{b.parts.map(([v, colour]) => <i key={colour} style={{ width: `${max > 0 ? (Math.max(v, 0) / max) * 100 : 0}%`, background: colour }} />)}</div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const TABLES = [['sales', 'Sales'], ['solids', 'Solids'], ['moves', 'All movements']] as const;
type Table = (typeof TABLES)[number][0];

const name: DataColumn<DashRow> = { key: 'name', header: 'Product', render: (p) => p.name, sortValue: (p) => p.name, footerCell: <strong>Total</strong> };
const figure = (key: string, header: string, rows: DashRow[], get: (p: DashRow) => number): DataColumn<DashRow> => ({
  key, header, align: 'right', render: (p) => n(get(p), 1), sortValue: get, footerCell: <strong>{n(rows.reduce((a, p) => a + get(p), 0), 1)}</strong>,
});

/** Sales and solids compared across products, with the exact figures in one table below. */
export function Breakdown({ products, all }: { products: DashRow[]; all: DashRow[] }) {
  const [table, setTable] = useState<Table>('sales');
  const sold = products.filter((p) => p.figures.sales.qty > 0.0005);
  const columns: Record<Table, DataColumn<DashRow>[]> = {
    sales: [name,
      { key: 'qty', header: 'Quantity sold', align: 'right', render: (p) => `${n(p.figures.sales.qty, 1)} ${unitName(p.unit)}`, sortValue: (p) => p.figures.sales.qty },
      figure('fat', 'Fat KG', sold, (p) => p.figures.sales.fat), figure('snf', 'SNF KG', sold, (p) => p.figures.sales.snf), figure('ts', 'Total solids KG', sold, (p) => ts(p.figures.sales))],
    solids: [name,
      figure('ots', 'Opening TS', products, (p) => ts(p.figures.opening)),
      figure('mts', 'Made / received TS', products, (p) => ts(p.figures.made) + ts(p.figures.received) + ts(p.figures.returned)),
      figure('sts', 'Sold / sent TS', products, (p) => ts(p.figures.sales) + ts(p.figures.despatch)),
      figure('uts', 'Used TS', products, (p) => ts(p.figures.used)),
      figure('cfat', 'Closing fat', products, (p) => p.figures.closing.fat), figure('csnf', 'Closing SNF', products, (p) => p.figures.closing.snf), figure('cts', 'Closing TS', products, (p) => ts(p.figures.closing))],
    moves: [{ key: 'name', header: 'Product', render: (p) => `${p.name} (${unitName(p.unit)})`, sortValue: (p) => p.name },
      ...COLUMNS.map(([k, label]): DataColumn<DashRow> => ({ key: k, header: label, align: 'right', render: (p) => (Math.abs(p.figures[k].qty) > 0.0005 ? n(p.figures[k].qty, 1) : '-'), sortValue: (p) => p.figures[k].qty }))],
  };
  const rows = table === 'sales' ? sold : table === 'solids' ? products : all;
  return (
    <>
      <div className="sd-two">
        <Ranking title="What sold" note="Products ranked by the total solids sold" empty="Nothing was sold in this period."
          bars={sold.map((p) => ({ id: p.id, name: p.name, value: `${n(p.figures.sales.qty, 0)} ${unitName(p.unit)}`, total: ts(p.figures.sales), parts: [[p.figures.sales.fat, FAT], [p.figures.sales.snf, SNF]] }))} />
        <Ranking title="Where the solids are" note="Fat and SNF held in stock, KG" empty="No solids in stock."
          bars={products.filter((p) => ts(p.figures.closing) > 0.05).map((p) => ({ id: p.id, name: p.name, value: n(ts(p.figures.closing), 1), total: ts(p.figures.closing), parts: [[p.figures.closing.fat, FAT], [p.figures.closing.snf, SNF]] }))} />
      </div>
      <section className="sd-panel">
        <div className="sd-panel-head">
          <h3>Figures</h3>
          <div className="sd-seg" role="group" aria-label="Which table">
            {TABLES.map(([k, label]) => <button key={k} type="button" aria-pressed={table === k} onClick={() => setTable(k)}>{label}</button>)}
          </div>
        </div>
        <DataTable key={table} rows={rows} columns={columns[table]} getRowKey={(p) => String(p.id)} searchable={false} paginate={false} dense showTotalsRow={table !== 'moves'} emptyMessage="Nothing to show in this period." />
      </section>
    </>
  );
}
