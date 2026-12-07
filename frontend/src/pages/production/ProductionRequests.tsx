import { DeliteBack } from '../../components/DeliteBack';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, getLocalTodayIso } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import type { BadgeTone } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface Template { product_id: number; product_name: string }
interface Request {
  id: number; request_no: string; request_date: string; product_id: number; product_name: string; qty_requested: number;
  uom: string; team: string; remarks: string | null; status: 'requested' | 'acknowledged' | 'cancelled' | 'closed';
}

const TONE: Record<Request['status'], BadgeTone> = { requested: 'amber', acknowledged: 'green', cancelled: 'grey', closed: 'indigo' };
const cell = { padding: '8px 10px', borderBottom: '1px solid var(--border)', textAlign: 'left' as const };

/** Step 1: the production team's request for a quantity of a milk product, acknowledged by the team. */
export default function ProductionRequests() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<Request[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ request_date: getLocalTodayIso(), product_id: '', qty_requested: '', team: '', remarks: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, t] = await Promise.all([api.get<Request[]>('/mfg/requests'), api.get<{ templates: Template[] }>('/mfg/templates')]);
      setRows(r.data);
      setTemplates(t.data.templates);
      setForm((f) => (f.product_id || t.data.templates.length === 0 ? f : { ...f, product_id: String(t.data.templates[0].product_id) }));
      setError('');
    } catch (err) { setError(getApiErrorMessage(err, 'Could not load the requests.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api.post('/mfg/requests', { ...form, product_id: Number(form.product_id), qty_requested: Number(form.qty_requested) });
      setForm((f) => ({ ...f, qty_requested: '', remarks: '' }));
      await load();
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save the request.')); } finally { setBusy(false); }
  };
  const act = async (id: number, action: 'acknowledge' | 'cancel') => {
    setError('');
    try { await api.post(`/mfg/requests/${id}/${action}`); await load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not update the request.')); }
  };

  const input = { height: 34, padding: '0 8px', border: '1px solid var(--border)', borderRadius: 6 };
  return (
    <Page><DeliteBack />
      <PageHeader title="Production Requests" subtitle="The quantity the production team asks for. The planner builds the preparation chart from it." />
      {error && <ErrorBanner message={error} />}
      <form onSubmit={create} className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end', padding: 16, marginBottom: 16 }}>
        <label>Date<br /><input type="date" style={input} value={form.request_date} onChange={(e) => setForm({ ...form, request_date: e.target.value })} required /></label>
        <label>Product<br />
          <select style={input} value={form.product_id} onChange={(e) => setForm({ ...form, product_id: e.target.value })} required>
            {templates.map((t) => <option key={t.product_id} value={t.product_id}>{t.product_name}</option>)}
          </select>
        </label>
        <label>Quantity (Lit)<br /><input type="number" min="1" step="any" style={{ ...input, width: 120 }} value={form.qty_requested} onChange={(e) => setForm({ ...form, qty_requested: e.target.value })} required /></label>
        <label>Team<br /><input style={input} value={form.team} onChange={(e) => setForm({ ...form, team: e.target.value })} placeholder="Requested by team" required /></label>
        <label style={{ flex: 1, minWidth: 180 }}>Remarks<br /><input style={{ ...input, width: '100%' }} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></label>
        <button className="btn btn-primary" disabled={busy || templates.length === 0}>Add request</button>
      </form>
      {loading ? <LoadingSpinner /> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
            <thead><tr style={{ background: '#f8fafc' }}>{['Request', 'Date', 'Product', 'Quantity (Lit)', 'Team', 'Status', ''].map((h) => <th key={h} style={{ ...cell, fontWeight: 700 }}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td style={cell} colSpan={7}>No requests yet.</td></tr>}
              {rows.map((r) => (
                <tr key={r.id}>
                  <td style={cell}>{r.request_no}</td><td style={cell}>{formatDateDDMMYYYY(r.request_date)}</td><td style={cell}>{r.product_name}</td>
                  <td style={cell}>{Number(r.qty_requested).toLocaleString('en-IN')}</td><td style={cell}>{r.team}</td>
                  <td style={cell}><StatusBadge tone={TONE[r.status]}>{r.status}</StatusBadge></td>
                  <td style={{ ...cell, whiteSpace: 'nowrap' }}>
                    {r.status === 'requested' && <button className="btn btn-secondary" onClick={() => void act(r.id, 'acknowledge')}>Acknowledge</button>}{' '}
                    {r.status === 'acknowledged' && <button className="btn btn-primary" onClick={() => navigate(`/production/charts/new?request=${r.id}`)}>Prepare chart</button>}{' '}
                    {(r.status === 'requested' || r.status === 'acknowledged') && <button className="btn btn-secondary" onClick={() => void act(r.id, 'cancel')}>Cancel</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
