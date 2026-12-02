import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso } from '../lib/format';
import { ErrorBanner } from './UiPrimitives';
import { LoadingSpinner } from './LoadingSpinner';

interface Transfer {
  id: number; transfer_date: string; sent_at: string | null; vehicle_number: string; driver_name: string | null; dc_number: string | null;
  product_name: string; unit: string; destination_name: string; destination_code: string;
  sent_qty: number; sent_fat_pct: number | null; sent_snf_pct: number | null; status: 'in_transit' | 'received' | 'rejected';
  received_qty: number | null; cells?: unknown[] | null;
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '');
const f = (v: number | null, dp = 0) => (v == null ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const td = { padding: '5px 8px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' as const };
const STATUS: Record<Transfer['status'], { label: string; color: string }> = {
  in_transit: { label: 'In transit', color: '#b45309' }, received: { label: 'Received', color: '#15803d' }, rejected: { label: 'Rejected', color: '#b91c1c' },
};

/** Read-only list of the Dairy to Dairy dispatches typed on the CC to CC form (edit them on the Transfers page). */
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
      setError(getApiErrorMessage(err, 'Could not load the Dairy to Dairy dispatches.'));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);

  const input = { height: 32, padding: '2px 6px', fontSize: '0.85rem', borderRadius: 4, border: '1px solid #cbd5e1' };
  return (
    <div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', margin: '0 0 12px' }}>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>From<input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} style={input} /></label>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>To<input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} style={input} /></label>
        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Sent from our dairy to another CC or dairy. Edit them on the Transfers page.</span>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading ? (
        <div style={{ padding: '2rem 0', display: 'flex', justifyContent: 'center' }}><LoadingSpinner size="md" label="Loading…" /></div>
      ) : rows.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>No Dairy to Dairy dispatches in this period.</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: '0.84rem', width: '100%' }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                {['Date', 'Time', 'DC no', 'Tanker', 'Driver', 'To (CC / dairy)', 'Product', 'Sent', 'Fat %', 'SNF %', 'Received', 'Status'].map((h) => <th key={h} style={{ ...td, fontWeight: 700 }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td style={td}>{ddmm(r.transfer_date)}</td><td style={td}>{time(r.sent_at)}</td><td style={td}>{r.dc_number ?? ''}</td>
                  <td style={td}>{r.vehicle_number}</td><td style={td}>{r.driver_name ?? ''}</td>
                  <td style={td}>{r.destination_name} ({r.destination_code})</td><td style={td}>{r.product_name}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{f(r.sent_qty)} {r.unit}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{f(r.sent_fat_pct, 2)}</td><td style={{ ...td, textAlign: 'right' }}>{f(r.sent_snf_pct, 2)}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{r.received_qty != null ? `${f(r.received_qty)} ${r.unit}` : ''}</td>
                  <td style={{ ...td, fontWeight: 700, color: STATUS[r.status].color }}>{STATUS[r.status].label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
