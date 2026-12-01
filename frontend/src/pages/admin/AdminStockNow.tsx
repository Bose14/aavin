import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { ErrorBanner } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface Row { product_id: number; code: string; name: string; unit: string; in_stock: number | null; opening_set: boolean; in_transit: number }

const n = (v: number | null, dp = 0) => (v == null ? '—' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: 3 }));
const cell = { padding: '4px 10px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' as const };

export default function AdminStockNow() {
  const [rows, setRows] = useState<Row[]>([]);
  const [asOf, setAsOf] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get<{ as_of: string; rows: Row[] }>('/transfers/stock-now');
      setRows(res.data.rows);
      setAsOf(res.data.as_of);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the stock.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const shown = rows.filter((r) => r.opening_set || r.in_transit > 0);
  const missing = rows.length - shown.length;

  return (
    <Page>
      <PageHeader title="Stock Now" subtitle={`What the dairy holds of each product${asOf ? ` as of ${asOf.slice(8, 10)}/${asOf.slice(5, 7)}/${asOf.slice(0, 4)}` : ''}, from the product ledgers, and what has been sent out but not yet acknowledged by the other dairy.`} />
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading ? (
        <div style={{ padding: '2rem 0', display: 'flex', justifyContent: 'center' }}><LoadingSpinner size="md" label="Loading…" /></div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: '0.9rem' }}>
            <thead>
              <tr>{['Product', 'In stock', 'In transit (not yet acknowledged)', 'Unit'].map((h, i) => (
                <th key={h} style={{ ...cell, textAlign: i === 0 || i === 3 ? 'left' : 'right', fontWeight: 600, background: 'var(--surface-2, #f1f5f9)' }}>{h}</th>))}</tr>
            </thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={4} style={{ ...cell, color: 'var(--text-muted)' }}>No product has an opening balance yet. Set one on the Product Ledgers page to start tracking its stock.</td></tr>}
              {shown.map((r) => (
                <tr key={r.product_id}>
                  <td style={cell}>{r.name}</td>
                  <td style={{ ...cell, textAlign: 'right', fontWeight: 700, color: r.in_stock != null && r.in_stock < 0 ? 'var(--danger)' : undefined }}>{r.opening_set ? n(r.in_stock) : 'Not set up'}</td>
                  <td style={{ ...cell, textAlign: 'right' }}>{r.in_transit ? n(r.in_transit) : '—'}</td>
                  <td style={cell}>{r.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {missing > 0 && <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{missing} products with no opening balance are not shown.</p>}
        </div>
      )}
    </Page>
  );
}
