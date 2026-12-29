import { useState } from 'react';
import api, { getApiErrorMessage } from '../../../lib/api';
import { formatNumber as n, ddmmyyyy } from '../../../lib/format';
import { ErrorBanner } from '../../../components/UiPrimitives';
import { DataTable, type DataColumn } from '../../../components/DataTable';
import { active, inUnit, movedIn, movedOut, unitName, type DayProduct } from './types';

interface Led { id: number; entry_date: string; qty_kg: number; kg_fat: number; kg_snf: number; qty_l: number; qty_nos: number; movement_type: string; note: string | null }

const qty = (v: number) => n(v, 1);
const pct = (part: number, kg: number) => (kg > 0 ? n((part / kg) * 100, 2) : '-');
const COLUMNS: DataColumn<DayProduct>[] = [
  { key: 'name', header: 'Product', render: (p) => `${p.name} (${unitName(p.unit)})` },
  { key: 'opening', header: 'Opening', align: 'right', render: (p) => qty(inUnit(p.unit, p.opening)) },
  { key: 'in', header: 'In', align: 'right', render: (p) => qty(movedIn(p)) },
  { key: 'out', header: 'Out', align: 'right', render: (p) => qty(movedOut(p)) },
  { key: 'closing', header: 'Closing', align: 'right', render: (p) => <strong>{qty(inUnit(p.unit, p.closing))}</strong> },
  { key: 'fat', header: 'Fat KG', align: 'right', render: (p) => n(p.closing.fat, 1) },
  { key: 'snf', header: 'SNF KG', align: 'right', render: (p) => n(p.closing.snf, 1) },
  { key: 'fatp', header: 'Fat %', align: 'right', render: (p) => pct(p.closing.fat, p.closing.kg) },
  { key: 'snfp', header: 'SNF %', align: 'right', render: (p) => pct(p.closing.snf, p.closing.kg) },
];
const LEDGER: DataColumn<Led>[] = [
  { key: 'date', header: 'Date', render: (l) => ddmmyyyy(l.entry_date) },
  { key: 'type', header: 'Movement', render: (l) => l.movement_type.replace(/_/g, ' ').toLowerCase() },
  { key: 'kg', header: 'KG', align: 'right', render: (l) => n(l.qty_kg, 1) },
  { key: 'l', header: 'Lit', align: 'right', render: (l) => n(l.qty_l, 1) },
  { key: 'nos', header: 'Nos', align: 'right', render: (l) => n(l.qty_nos) },
  { key: 'fat', header: 'Fat KG', align: 'right', render: (l) => n(l.kg_fat, 2) },
  { key: 'snf', header: 'SNF KG', align: 'right', render: (l) => n(l.kg_snf, 2) },
  { key: 'note', header: 'Note', render: (l) => l.note ?? '' },
];

/** Every product's stock on the date; a row opens its movements. */
export function StockList({ products }: { products: DayProduct[] }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<DayProduct | null>(null);
  const [ledger, setLedger] = useState<Led[]>([]);
  const [error, setError] = useState('');
  const show = async (p: DayProduct) => {
    setOpen(p); setLedger([]);
    try { setLedger((await api.get<Led[]>(`/mfg/stock/${p.id}/ledger`)).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the movements.')); }
  };
  return (
    <>
      {error && <ErrorBanner message={error} />}
      <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginBottom: 8 }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show all products</label>
      <DataTable rows={all ? products : products.filter(active)} columns={COLUMNS} getRowKey={(p) => String(p.id)} onRowClick={(p) => void show(p)} paginate={false} dense emptyMessage="No stock on this date. Tick Show all products to see every product." />
      {open && (
        <div style={{ marginTop: 16 }}>
          <h3 style={{ margin: '0 0 8px' }}>{open.name}: movements</h3>
          <DataTable rows={ledger} columns={LEDGER} getRowKey={(l) => String(l.id)} searchable={false} dense emptyMessage="No movements yet." />
        </div>
      )}
    </>
  );
}
