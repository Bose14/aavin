import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, getLocalTodayIso } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import type { BadgeTone } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Field, FormBar } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';
import PrepChartEditor from './PrepChartEditor';
import ProductionBatch from './ProductionBatch';

interface Template { product_id: number; product_name: string }
interface Request {
  id: number; request_no: string; request_date: string; product_id: number; product_name: string; qty_requested: number;
  uom: string; team: string; remarks: string | null; status: 'requested' | 'acknowledged' | 'cancelled' | 'closed';
}

const TONE: Record<Request['status'], BadgeTone> = { requested: 'amber', acknowledged: 'green', cancelled: 'grey', closed: 'indigo' };

/** Step 1: the production team's request for a quantity of a milk product, acknowledged by the team. */
export default function ProductionRequests() {
  const [rows, setRows] = useState<Request[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [chartRequestId, setChartRequestId] = useState<number | null>(null);
  const [activeBatchId, setActiveBatchId] = useState<number | null>(null);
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

  const columns: DataColumn<Request>[] = [
    { key: 'no', header: 'Request', render: (r) => r.request_no, sortValue: (r) => r.request_no, searchValue: (r) => `${r.request_no} ${r.product_name} ${r.team}` },
    { key: 'date', header: 'Date', render: (r) => formatDateDDMMYYYY(r.request_date), sortValue: (r) => r.request_date },
    { key: 'product', header: 'Product', render: (r) => r.product_name, sortValue: (r) => r.product_name },
    { key: 'qty', header: 'Quantity (Lit)', align: 'right', render: (r) => Number(r.qty_requested).toLocaleString('en-IN'), sortValue: (r) => Number(r.qty_requested) },
    { key: 'team', header: 'Team', render: (r) => r.team, sortValue: (r) => r.team },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={TONE[r.status]}>{r.status}</StatusBadge>, sortValue: (r) => r.status },
    {
      key: 'actions', header: '', render: (r) => (
        <span style={{ whiteSpace: 'nowrap' }}>
          {r.status === 'requested' && <button className="btn btn-secondary" onClick={() => void act(r.id, 'acknowledge')}>Acknowledge</button>}{' '}
          {r.status === 'acknowledged' && <button className="btn btn-primary" onClick={() => setChartRequestId(r.id)}>Prepare chart</button>}{' '}
          {(r.status === 'requested' || r.status === 'acknowledged') && <button className="btn btn-secondary" onClick={() => void act(r.id, 'cancel')}>Cancel</button>}
        </span>
      ),
    },
  ];
  return (
    <Page>
      <PageHeader title="Production Requests" subtitle="The quantity the production team asks for. The planner builds the preparation chart from it." />
      {error && <ErrorBanner message={error} />}
      <FormBar onSubmit={create}>
        <Field label="Date"><input type="date" className="field-input" value={form.request_date} onChange={(e) => setForm({ ...form, request_date: e.target.value })} required /></Field>
        <Field label="Product">
          <select className="field-input" value={form.product_id} onChange={(e) => setForm({ ...form, product_id: e.target.value })} required>
            {templates.map((t) => <option key={t.product_id} value={t.product_id}>{t.product_name}</option>)}
          </select>
        </Field>
        <Field label="Quantity (Lit)" size="sm"><input type="number" min="1" step="any" className="field-input" value={form.qty_requested} onChange={(e) => setForm({ ...form, qty_requested: e.target.value })} required /></Field>
        <Field label="Team"><input className="field-input" value={form.team} onChange={(e) => setForm({ ...form, team: e.target.value })} placeholder="Requested by team" required /></Field>
        <Field label="Remarks" size="grow"><input className="field-input" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
        <button className="btn btn-primary" disabled={busy || templates.length === 0}>Add request</button>
      </FormBar>
      <DataTable
        loading={loading}
        rows={rows}
        columns={columns}
        getRowKey={(r) => String(r.id)}
        searchPlaceholder="Search request, product or team"
        emptyMessage="No requests yet."
      />
      {chartRequestId != null && (
        <PrepChartEditor
          chartId="new"
          requestIdParam={chartRequestId}
          onClose={() => { setChartRequestId(null); void load(); }}
          onSaved={() => void load()}
          onBatchStarted={(bid) => { setChartRequestId(null); setActiveBatchId(bid); void load(); }}
        />
      )}
      {activeBatchId != null && (
        <ProductionBatch
          batchId={activeBatchId}
          onClose={() => { setActiveBatchId(null); void load(); }}
          onSaved={() => void load()}
        />
      )}
    </Page>
  );
}
