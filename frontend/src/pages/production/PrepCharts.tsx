import { DeliteBack } from '../../components/DeliteBack';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import type { BadgeTone } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface Chart {
  id: number; chart_no: string; chart_date: string; product_name: string; batch_litres: number; whole_milk_litres: number | null;
  status: string; status_ok: 'OK' | 'ADJUST' | null;
}
export const CHART_TONE: Record<string, BadgeTone> = {
  draft: 'grey', submitted: 'amber', approved: 'green', issued: 'indigo', in_production: 'indigo', produced: 'green', closed: 'grey', cancelled: 'red',
};
const cell = { padding: '8px 10px', borderBottom: '1px solid var(--border)', textAlign: 'left' as const };

/** Step 3: every preparation chart with its status and the whole milk it needs. */
export default function PrepCharts() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<Chart[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setRows((await api.get<Chart[]>('/mfg/charts')).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the charts.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <Page><DeliteBack />
      <PageHeader title="Preparation Charts" subtitle="The planner's chart for each batch. Whole milk required is calculated; nothing is typed twice.">
        <button className="btn btn-primary" onClick={() => navigate('/production/charts/new')}>+ New chart</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      {loading ? <LoadingSpinner /> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
            <thead><tr style={{ background: '#f8fafc' }}>{['Chart', 'Date', 'Product', 'Batch (Lit)', 'Whole milk required (Lit)', 'Result', 'Status'].map((h) => <th key={h} style={{ ...cell, fontWeight: 700 }}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td style={cell} colSpan={7}>No charts yet.</td></tr>}
              {rows.map((r) => (
                <tr key={r.id} onClick={() => navigate(`/production/charts/${r.id}`)} style={{ cursor: 'pointer' }}>
                  <td style={cell}>{r.chart_no}</td><td style={cell}>{formatDateDDMMYYYY(r.chart_date)}</td><td style={cell}>{r.product_name}</td>
                  <td style={cell}>{Number(r.batch_litres).toLocaleString('en-IN')}</td>
                  <td style={{ ...cell, fontWeight: 700 }}>{r.whole_milk_litres != null ? Math.round(r.whole_milk_litres).toLocaleString('en-IN') : '-'}</td>
                  <td style={cell}>{r.status_ok ?? '-'}</td>
                  <td style={cell}><StatusBadge tone={CHART_TONE[r.status] ?? 'grey'}>{r.status.replace('_', ' ')}</StatusBadge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
