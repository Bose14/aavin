import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso, ddmmyyyy } from '../lib/format';
import { ErrorBanner } from './UiPrimitives';
import { DataTable } from './DataTable';
import type { DataColumn } from './DataTable';

interface Transfer {
  id: number; transfer_date: string; sent_at: string | null; vehicle_number: string; driver_name: string | null; dc_number: string | null;
  product_name: string; unit: string; destination_name: string; destination_code: string;
  sent_qty: number; sent_fat_pct: number | null; sent_snf_pct: number | null; status: 'in_transit' | 'received' | 'rejected';
  received_qty: number | null; cells?: unknown[] | null;
}

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '');
const f = (v: number | null, dp = 0) => (v == null ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const STATUS: Record<Transfer['status'], { label: string; color: string }> = {
  in_transit: { label: 'In transit', color: '#b45309' }, received: { label: 'Received', color: '#15803d' }, rejected: { label: 'Rejected', color: '#b91c1c' },
};

/** Read-only list of the Dairy to Metro / Union dispatches typed on the CC to CC form (edit them on the Transfers page). */
export default function CcToCcRecords() {
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<Transfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get<Transfer[]>('/transfers', { params: { from, to } });
      setRows(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the Dairy to Metro / Union dispatches.'));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);

  const columns: DataColumn<Transfer>[] = [
    { key: 'date', header: 'Date', render: (r) => ddmmyyyy(r.transfer_date), sortValue: (r) => r.transfer_date, searchValue: (r) => `${r.dc_number ?? ''} ${r.vehicle_number} ${r.driver_name ?? ''} ${r.destination_name} ${r.product_name}` },
    { key: 'time', header: 'Time', render: (r) => time(r.sent_at) },
    { key: 'dc', header: 'DC no', render: (r) => r.dc_number ?? '', sortValue: (r) => r.dc_number ?? '' },
    { key: 'tanker', header: 'Tanker', render: (r) => r.vehicle_number, sortValue: (r) => r.vehicle_number },
    { key: 'driver', header: 'Driver', render: (r) => r.driver_name ?? '' },
    { key: 'to', header: 'To (CC / dairy)', render: (r) => `${r.destination_name} (${r.destination_code})`, sortValue: (r) => r.destination_name },
    { key: 'product', header: 'Product', render: (r) => r.product_name, sortValue: (r) => r.product_name },
    { key: 'sent', header: 'Sent', align: 'right', render: (r) => `${f(r.sent_qty)} ${r.unit}`, sortValue: (r) => r.sent_qty },
    { key: 'fat', header: 'Fat %', align: 'right', render: (r) => f(r.sent_fat_pct, 2), sortValue: (r) => r.sent_fat_pct ?? 0 },
    { key: 'snf', header: 'SNF %', align: 'right', render: (r) => f(r.sent_snf_pct, 2), sortValue: (r) => r.sent_snf_pct ?? 0 },
    { key: 'received', header: 'Received', align: 'right', render: (r) => (r.received_qty != null ? `${f(r.received_qty)} ${r.unit}` : ''), sortValue: (r) => r.received_qty ?? 0 },
    { key: 'status', header: 'Status', render: (r) => <strong style={{ color: STATUS[r.status].color }}>{STATUS[r.status].label}</strong>, sortValue: (r) => r.status },
  ];
  return (
    <div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <DataTable
        loading={loading}
        rows={rows}
        columns={columns}
        getRowKey={(r) => String(r.id)}
        searchPlaceholder="Search DC, tanker, driver or destination"
        emptyMessage="No Dairy to Metro / Union dispatches in this period."
        filters={[
          { key: 'from', label: 'From', type: 'date', value: from, max: to, onChange: (v) => v && setFrom(v) },
          { key: 'to', label: 'To', type: 'date', value: to, min: from, onChange: (v) => v && setTo(v) },
        ]}
        filterActions={<span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Sent from our dairy to another CC or dairy. Edit them on the Transfers page.</span>}
      />
    </div>
  );
}
