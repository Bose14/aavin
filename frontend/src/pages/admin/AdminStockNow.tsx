import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { ErrorBanner } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface Row { product_id: number; code: string; name: string; unit: string; in_stock: number | null; opening_set: boolean; in_transit: number }

const n = (v: number | null, dp = 0) => (v == null ? '—' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: 3 }));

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

  const milk = rows[0];

  return (
    <Page>
      <PageHeader title="Stock Now" subtitle={`Milk available in the dairy${asOf ? ` as of ${asOf.slice(8, 10)}/${asOf.slice(5, 7)}/${asOf.slice(0, 4)}` : ''}: accepted milk received, minus what has been sent to other dairies.`} />
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading ? (
        <div style={{ padding: '2rem 0', display: 'flex', justifyContent: 'center' }}><LoadingSpinner size="md" label="Loading…" /></div>
      ) : (
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
          <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '1rem 1.5rem', minWidth: 220 }}>
            <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Milk available in dairy</div>
            <div style={{ fontSize: '1.8rem', fontWeight: 700, color: milk && (milk.in_stock ?? 0) < 0 ? 'var(--danger)' : undefined }}>{n(milk?.in_stock ?? 0)} <span style={{ fontSize: '1rem', fontWeight: 500 }}>{milk?.unit ?? 'L'}</span></div>
            {milk && !milk.opening_set && <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginTop: 4 }}>No opening balance set, counted from zero.</div>}
          </div>
          <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '1rem 1.5rem', minWidth: 220 }}>
            <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Sent, not yet acknowledged</div>
            <div style={{ fontSize: '1.8rem', fontWeight: 700 }}>{n(milk?.in_transit ?? 0)} <span style={{ fontSize: '1rem', fontWeight: 500 }}>{milk?.unit ?? 'L'}</span></div>
          </div>
        </div>
      )}
    </Page>
  );
}
