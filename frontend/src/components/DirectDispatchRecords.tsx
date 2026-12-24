import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { ddmmyyyy } from '../lib/format';
import { ConfirmDialog, ErrorBanner, StatusBadge } from './UiPrimitives';
import { DataTable } from './DataTable';
import type { DataColumn } from './DataTable';
import ReceiptEntryModal from './ReceiptEntryModal';
import DirectAckModal from './DirectAckModal';
import type { DirectDispatch } from '../lib/directDispatch';

const n = (v: number | null, dp = 0) => (v == null ? '—' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: 2 }));
const STATUS = { in_transit: ['In transit', 'amber'], received: ['Received', 'green'], rejected: ['Rejected', 'red'] } as const;

/**
 * BMC tankers sent straight to another union in a period. view "dispatch": edit / delete the dispatch.
 * view "ack": record, edit or delete what that union reports back. Change `reloadKey` to read them again.
 */
export default function DirectDispatchRecords({ view, from, to, reloadKey = 0 }: { view: 'dispatch' | 'ack'; from: string; to: string; reloadKey?: number }) {
  const [rows, setRows] = useState<DirectDispatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<DirectDispatch | null>(null);
  const [deleting, setDeleting] = useState<DirectDispatch | null>(null);
  const [busy, setBusy] = useState(false);
  const isAck = view === 'ack';

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get<DirectDispatch[]>('/transfers/bmc-direct', { params: { from, to } });
      setRows(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the BMC dispatches.'));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { void load(); }, [load, reloadKey]);

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.delete(`/transfers/bmc-direct/${deleting.id}${isAck ? '/receipt' : ''}`);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not delete.'));
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };

  const columns: DataColumn<DirectDispatch>[] = [
    { key: 'date', header: 'Date', render: (r) => ddmmyyyy(r.trip_date), sortValue: (r) => r.trip_date, searchValue: (r) => `${r.dc_numbers} ${r.vehicle_number} ${r.destination} ${r.bmcs}` },
    { key: 'dc', header: 'DC no', render: (r) => r.dc_numbers },
    { key: 'tanker', header: 'Tanker', render: (r) => r.vehicle_number, sortValue: (r) => r.vehicle_number },
    { key: 'bmcs', header: 'BMCs', render: (r) => r.bmcs },
    { key: 'to', header: 'To (union)', render: (r) => r.destination, sortValue: (r) => r.destination },
    { key: 'mode', header: 'Mode of milk', render: (r) => r.mode_of_milk || '—' },
    { key: 'sent', header: 'Sent L', align: 'right', render: (r) => n(r.sent_qty), sortValue: (r) => r.sent_qty },
    { key: 'fat', header: 'Fat %', align: 'right', render: (r) => n(r.sent_fat_pct, 2) },
    { key: 'snf', header: 'SNF %', align: 'right', render: (r) => n(r.sent_snf_pct, 2) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</StatusBadge>, sortValue: (r) => r.status },
    { key: 'received', header: 'Received L', align: 'right', render: (r) => n(r.received_qty) },
    { key: 'diff', header: 'Difference L', align: 'right', render: (r) => (r.received_qty == null ? '—' : n(r.received_qty - r.sent_qty)) },
    { key: 'actions', header: 'Action', render: (r) => {
      const canDelete = !isAck || r.status !== 'in_transit';
      const name = isAck ? 'Delete acknowledgement' : 'Delete dispatch';
      return (
        <span style={{ display: 'flex', gap: 6, whiteSpace: 'nowrap' }}>
          {(isAck || r.status === 'in_transit') && (
            <button type="button" className="btn-secondary" onClick={() => setOpen(r)}>{isAck && r.status === 'in_transit' ? 'Record acknowledgement' : 'Edit / Modify'}</button>
          )}
          {canDelete && (
            <button type="button" className="btn-secondary" style={{ color: 'var(--danger)' }} onClick={() => setDeleting(r)} title={name} aria-label={name}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5" /></svg>
            </button>
          )}
        </span>
      );
    } },
  ];

  return (
    <div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <DataTable loading={loading} rows={rows} columns={columns} getRowKey={(r) => String(r.id)}
        searchPlaceholder="Search DC, tanker, BMC or union" emptyMessage="No BMC to other union dispatches in this period." />
      {open && !isAck && <ReceiptEntryModal mode="direct" editTripId={String(open.id)} onClose={() => setOpen(null)} onSuccess={() => { void load(); }} />}
      {open && isAck && <DirectAckModal dispatch={open} onClose={() => setOpen(null)} onSaved={() => { void load(); }} />}
      <ConfirmDialog
        open={Boolean(deleting)}
        title={isAck ? 'Delete this acknowledgement?' : 'Delete this dispatch?'}
        message={deleting ? (isAck
          ? `The acknowledgement of DC ${deleting.dc_numbers} will be deleted and the dispatch goes back to In transit. The dispatch itself is kept.`
          : `DC ${deleting.dc_numbers}, ${n(deleting.sent_qty)} L to ${deleting.destination} on ${ddmmyyyy(deleting.trip_date)}${deleting.status === 'in_transit' ? '' : ', with its acknowledgement,'} will be permanently deleted and the litres go back to the BMC balances. This cannot be undone.`) : ''}
        confirmLabel="Delete"
        danger
        loading={busy}
        onConfirm={() => void remove()}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
