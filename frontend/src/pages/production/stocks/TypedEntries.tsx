import { useState } from 'react';
import { ddmmyyyy, formatNumber as n } from '../../../lib/format';
import { ConfirmDialog } from '../../../components/UiPrimitives';
import { DataTable } from '../../../components/DataTable';

export interface TypedEntry { id: number; date: string; product: string; unit: string; type: string; qty: number; note: string; cancelled: boolean }
const OWN: Record<string, string> = { RECEIPT: 'Receipt', OPENING: 'Opening', PHYSICAL_ADJUSTMENT: 'Adjustment' };

/** The typed entries of a period, each with a cancel. */
export function TypedEntries({ entries, types, loading, busy, from, to, onFrom, onTo, onCancel }: {
  entries: TypedEntry[]; types: Array<{ code: string; label: string }>; loading: boolean; busy: boolean;
  from: string; to: string; onFrom: (v: string) => void; onTo: (v: string) => void; onCancel: (id: number) => void;
}) {
  const [asking, setAsking] = useState<number | null>(null);
  const label = (code: string) => OWN[code] ?? types.find((t) => t.code === code)?.label ?? code;
  return (
    <>
      <DataTable rows={entries} getRowKey={(e) => String(e.id)} loading={loading} dense emptyMessage="No entries in this period."
        filters={[
          { key: 'from', label: 'From', type: 'date', value: from, onChange: (v) => v && onFrom(v) },
          { key: 'to', label: 'To', type: 'date', value: to, onChange: (v) => v && onTo(v) },
        ]}
        columns={[
          { key: 'date', header: 'Date', render: (e: TypedEntry) => ddmmyyyy(e.date) },
          { key: 'product', header: 'Product', render: (e: TypedEntry) => e.product, searchValue: (e: TypedEntry) => e.product },
          { key: 'type', header: 'Entry', render: (e: TypedEntry) => label(e.type), searchValue: (e: TypedEntry) => label(e.type) },
          { key: 'qty', header: 'Quantity', align: 'right', render: (e: TypedEntry) => `${n(e.qty, 2)} ${e.unit}` },
          { key: 'note', header: 'Party / note', render: (e: TypedEntry) => e.note, searchValue: (e: TypedEntry) => e.note },
          { key: 'action', header: 'Action', render: (e: TypedEntry) => (e.cancelled ? 'Cancelled' : <button type="button" className="btn-secondary" disabled={busy} onClick={() => setAsking(e.id)}>Cancel</button>) },
        ]} />
      <ConfirmDialog open={asking != null} title="Cancel entry" message="Cancel this entry? It stays in the history but no longer counts in the stock." confirmLabel="Cancel entry" cancelLabel="Keep" danger
        onCancel={() => setAsking(null)} onConfirm={() => { const id = asking!; setAsking(null); onCancel(id); }} />
    </>
  );
}
