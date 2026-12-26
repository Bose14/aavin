import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, formatNumber as n } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { ProductRegisterView } from '../../components/ProductRegisterView';
import { PeriodStatementView } from '../../components/PeriodStatementView';

const VIEWS = [['day', 'Day'], ['register', 'Product register'], ['statement', 'Period statement']] as const;

interface Q { kg: number; fat: number; snf: number; l: number; nos: number }
interface P { id: number; name: string; unit: string; opening: Q; moves: Record<string, Q>; in_kg: number; out_kg: number; in_l: number; out_l: number; in_nos: number; out_nos: number; closing: Q }
/** A product is counted in its own unit: Lit, Nos or KG. Opening, In, Out and Closing are all shown in that unit (KG, fat and SNF follow). */
const isL = (p: { unit: string }) => p.unit.toLowerCase() === 'l';
const isNos = (p: { unit: string }) => p.unit.toLowerCase() === 'nos';
const UNIT = (p: { unit: string }) => (isL(p) ? 'Lit' : isNos(p) ? 'Nos' : 'KG');
const own = (p: P, q: Q) => (isL(p) ? q.l : isNos(p) ? q.nos : q.kg);
const pct = (a: number, kg: number) => (kg > 0 ? (a / kg) * 100 : 0);

/** Step 10: the daily ledger, opening + movements = closing, with quantity, fat and SNF; the same ledger as a product register and a period statement. */
export default function MfgDailyLedger() {
  const [view, setView] = useState<typeof VIEWS[number][0]>('day');
  const [date, setDate] = useState(getLocalTodayIso());
  const [data, setData] = useState<{ closed: boolean; products: P[] } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setData((await api.get<{ closed: boolean; products: P[] }>('/mfg/daily-ledger', { params: { date } })).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the ledger.')); }
  }, [date]);
  useEffect(() => { void load(); }, [load]);
  const num = (key: string, header: string, get: (p: P) => number, dp = 0, bold = false): DataColumn<P> => ({
    key, header, align: 'right', render: (p) => (bold ? <strong>{n(get(p), dp)}</strong> : n(get(p), dp)), sortValue: get,
  });
  const columns: DataColumn<P>[] = [
    { key: 'name', header: 'Product', render: (p) => p.name, sortValue: (p) => p.name, searchValue: (p) => p.name },
    { key: 'unit', header: 'Unit', render: (p) => UNIT(p), sortValue: (p) => UNIT(p) },
    num('opening', 'Opening', (p) => own(p, p.opening)),
    num('in', 'In', (p) => (isL(p) ? p.in_l : isNos(p) ? p.in_nos : p.in_kg)),
    num('out', 'Out', (p) => (isL(p) ? p.out_l : isNos(p) ? p.out_nos : p.out_kg)),
    num('closing', 'Closing', (p) => own(p, p.closing), 0, true),
    num('kg', 'Closing KG', (p) => p.closing.kg),
    num('fat', 'Fat KG', (p) => p.closing.fat, 1),
    num('snf', 'SNF KG', (p) => p.closing.snf, 1),
    num('fatpct', 'Fat %', (p) => pct(p.closing.fat, p.closing.kg), 2),
    num('snfpct', 'SNF %', (p) => pct(p.closing.snf, p.closing.kg), 2),
  ];
  type Move = { type: string; q: Q };
  const openProduct = (data?.products ?? []).find((p) => p.id === open);
  const moveColumns: DataColumn<Move>[] = [
    { key: 'type', header: 'Movement', render: (m) => m.type.replace(/_/g, ' ').toLowerCase() },
    { key: 'in', header: `In (${openProduct ? UNIT(openProduct) : 'KG'})`, align: 'right', render: (m) => { const v = openProduct ? own(openProduct, m.q) : m.q.kg; return v > 0 ? n(v) : ''; } },
    { key: 'out', header: `Out (${openProduct ? UNIT(openProduct) : 'KG'})`, align: 'right', render: (m) => { const v = openProduct ? own(openProduct, m.q) : m.q.kg; return v < 0 ? n(-v) : ''; } },
    { key: 'kg', header: 'KG', align: 'right', render: (m) => (m.q.kg ? n(m.q.kg) : '') },
    { key: 'fat', header: 'Fat KG', align: 'right', render: (m) => n(m.q.fat, 1) },
    { key: 'snf', header: 'SNF KG', align: 'right', render: (m) => n(m.q.snf, 1) },
  ];
  return (
    <Page>
      <PageHeader title="Daily Ledger" subtitle="Opening plus the day's movements gives the closing. Click a product to see the movements.">
        {view === 'day' && data && <StatusBadge tone={data.closed ? 'green' : 'amber'}>{data.closed ? 'day closed' : 'day open'}</StatusBadge>}
        <button className="btn btn-secondary" onClick={() => window.print()}>Print</button>
      </PageHeader>
      <div className="tab-bar">
        {VIEWS.map(([key, label]) => <button key={key} type="button" className={`tab${view === key ? ' active' : ''}`} onClick={() => setView(key)}>{label}</button>)}
      </div>
      {view === 'register' && <ProductRegisterView />}
      {view === 'statement' && <PeriodStatementView />}
      {view === 'day' && error && <ErrorBanner message={error} />}
      {view === 'day' && <DataTable
        rows={data?.products ?? []}
        columns={columns}
        getRowKey={(p) => String(p.id)}
        loading={!data && !error}
        searchable={false}
        paginate={false}
        dense
        onRowClick={(p) => setOpen(open === p.id ? null : p.id)}
        filters={[{ key: 'date', label: 'Date', type: 'date', value: date, onChange: (v) => v && setDate(v) }]}
        renderDetail={(p) => (open === p.id ? (
          <DataTable
            rows={Object.entries(p.moves).map(([type, q]) => ({ type, q }))}
            columns={moveColumns}
            getRowKey={(m) => m.type}
            searchable={false}
            paginate={false}
            dense
            emptyMessage="No movements on this date."
          />
        ) : null)}
      />}
    </Page>
  );
}
