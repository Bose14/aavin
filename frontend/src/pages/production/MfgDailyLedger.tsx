import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, formatNumber as n } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';

interface Q { kg: number; fat: number; snf: number; l: number; nos: number }
interface P { id: number; name: string; unit: string; opening: Q; moves: Record<string, Q>; in_kg: number; out_kg: number; closing: Q }
const pct = (a: number, kg: number) => (kg > 0 ? (a / kg) * 100 : 0);

/** Step 10: the Delite daily ledger, opening + movements = closing, with quantity, fat and SNF. */
export default function MfgDailyLedger() {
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
    num('opening', 'Opening KG', (p) => p.opening.kg),
    num('in', 'In KG', (p) => p.in_kg),
    num('out', 'Out KG', (p) => p.out_kg),
    num('closing', 'Closing KG', (p) => p.closing.kg, 0, true),
    num('lit', 'Closing Lit', (p) => p.closing.l),
    num('nos', 'Closing Nos', (p) => p.closing.nos),
    num('fat', 'Fat KG', (p) => p.closing.fat, 1),
    num('snf', 'SNF KG', (p) => p.closing.snf, 1),
    num('fatpct', 'Fat %', (p) => pct(p.closing.fat, p.closing.kg), 2),
    num('snfpct', 'SNF %', (p) => pct(p.closing.snf, p.closing.kg), 2),
  ];
  type Move = { type: string; q: Q };
  const moveColumns: DataColumn<Move>[] = [
    { key: 'type', header: 'Movement', render: (m) => m.type.replace(/_/g, ' ').toLowerCase() },
    { key: 'in', header: 'In KG', align: 'right', render: (m) => (m.q.kg > 0 ? n(m.q.kg) : '') },
    { key: 'out', header: 'Out KG', align: 'right', render: (m) => (m.q.kg < 0 ? n(-m.q.kg) : '') },
    { key: 'lit', header: 'Litres', align: 'right', render: (m) => (m.q.l ? n(m.q.l) : '') },
    { key: 'nos', header: 'Nos', align: 'right', render: (m) => (m.q.nos ? n(m.q.nos) : '') },
    { key: 'fat', header: 'Fat KG', align: 'right', render: (m) => n(m.q.fat, 1) },
    { key: 'snf', header: 'SNF KG', align: 'right', render: (m) => n(m.q.snf, 1) },
  ];
  return (
    <Page>
      <PageHeader title="Delite Daily Ledger" subtitle="Opening plus the day's movements gives the closing. Click a product to see the movements.">
        {data && <StatusBadge tone={data.closed ? 'green' : 'amber'}>{data.closed ? 'day closed' : 'day open'}</StatusBadge>}
        <button className="btn btn-secondary" onClick={() => window.print()}>Print</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <DataTable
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
      />
    </Page>
  );
}
