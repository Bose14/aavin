import { DeliteBack } from '../../components/DeliteBack';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface B { id: number; batch_no: string; chart_no: string; product_name: string; batch_litres: number; status: string; started_at: string | null; out_l: number | null }
const cell = { padding: '8px 10px', borderBottom: '1px solid var(--border)', textAlign: 'left' as const };

/** Step 5: every production batch. */
export default function ProductionBatches() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<B[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setRows((await api.get<B[]>('/mfg/batches')).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the batches.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <Page><DeliteBack />
      <PageHeader title="Production Batches" subtitle="Start a batch from an issued preparation chart." />
      {error && <ErrorBanner message={error} />}
      {loading ? <LoadingSpinner /> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
            <thead><tr style={{ background: '#f8fafc' }}>{['Batch', 'Chart', 'Product', 'Started', 'Planned (Lit)', 'Produced (Lit)', 'Status'].map((h) => <th key={h} style={{ ...cell, fontWeight: 700 }}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td style={cell} colSpan={7}>No batches yet.</td></tr>}
              {rows.map((r) => (
                <tr key={r.id} onClick={() => navigate(`/production/batches/${r.id}`)} style={{ cursor: 'pointer' }}>
                  <td style={cell}>{r.batch_no}</td><td style={cell}>{r.chart_no}</td><td style={cell}>{r.product_name}</td>
                  <td style={cell}>{r.started_at ? formatDateDDMMYYYY(r.started_at.slice(0, 10)) : '-'}</td>
                  <td style={cell}>{Number(r.batch_litres).toLocaleString('en-IN')}</td><td style={cell}>{r.out_l != null ? Math.round(r.out_l).toLocaleString('en-IN') : '-'}</td>
                  <td style={cell}><StatusBadge tone={r.status === 'confirmed' ? 'green' : 'amber'}>{r.status}</StatusBadge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
