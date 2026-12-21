import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { formatDateDDMMYYYY, getLocalTodayIso } from '../lib/format';
import { ErrorBanner, StatusBadge } from './UiPrimitives';
import type { BadgeTone } from './UiPrimitives';
import { Field } from './FormKit';
import { PageLoader } from './LoadingSpinner';
import PrepChartEditor from '../pages/production/PrepChartEditor';
import ProductionBatch from '../pages/production/ProductionBatch';

export interface FlowRequest {
  id: number; request_no: string; request_date: string; product_id: number; product_name: string; qty_requested: number;
  uom: string; team: string; remarks: string | null; status: 'requested' | 'acknowledged' | 'cancelled' | 'closed';
  chart_id?: number | null; batch_id?: number | null;
}
interface Template { product_id: number; product_name: string }
type Step = 'request' | 'chart' | 'batch';

const TONE: Record<FlowRequest['status'], BadgeTone> = { requested: 'amber', acknowledged: 'green', cancelled: 'grey', closed: 'indigo' };

export interface ProductionFlowDialogProps {
  /** Open from a request (any status), or leave out to start a new request. */
  request?: FlowRequest | null;
  /** Open from a preparation chart (a chart with no request, or "new" for a fresh chart with no request). */
  chartId?: number | 'new' | null;
  /** Open from a production batch. */
  batchId?: number | null;
  /** The step to show first; by default the furthest step that exists. */
  startStep?: Step;
  onClose: () => void;
  /** Something was saved: the page behind should reload its list. */
  onChanged: () => void;
}

/**
 * The whole production process for one product in one dialog: the request, the preparation chart (approval, issue to
 * production and its acknowledgement) and the production batch (actuals, lab test, posting to stock). It works for any
 * product that has a preparation template; nothing here is specific to one product.
 */
export default function ProductionFlowDialog({ request: initialRequest, chartId: initialChart, batchId: initialBatch, startStep, onClose, onChanged }: ProductionFlowDialogProps) {
  const [request, setRequest] = useState<FlowRequest | null>(initialRequest ?? null);
  const [chartId, setChartId] = useState<number | 'new' | null>(initialChart ?? initialRequest?.chart_id ?? null);
  const [chartStatus, setChartStatus] = useState<string | null>(null);
  const [batchId, setBatchId] = useState<number | null>(initialBatch ?? initialRequest?.batch_id ?? null);
  const [step, setStep] = useState<Step>(() => startStep ?? (initialBatch ?? initialRequest?.batch_id ? 'batch' : initialChart != null || initialRequest?.chart_id || initialRequest?.status === 'acknowledged' ? 'chart' : initialRequest ? 'request' : 'request'));
  const [templates, setTemplates] = useState<Template[]>([]);
  const [form, setForm] = useState({ request_date: getLocalTodayIso(), product_id: '', qty_requested: '', team: '', remarks: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadingTemplates, setLoadingTemplates] = useState(initialRequest == null && initialChart == null && initialBatch == null);

  useEffect(() => {
    if (!loadingTemplates) return;
    (async () => {
      try {
        const t = (await api.get<{ templates: Template[] }>('/mfg/templates')).data.templates;
        setTemplates(t);
        setForm((f) => (f.product_id || t.length === 0 ? f : { ...f, product_id: String(t[0].product_id) }));
      } catch (err) { setError(getApiErrorMessage(err, 'Could not load the products.')); } finally { setLoadingTemplates(false); }
    })();
  }, [loadingTemplates]);

  const refreshRequest = useCallback(async (id: number) => {
    const rows = (await api.get<FlowRequest[]>('/mfg/requests')).data;
    const r = rows.find((x) => x.id === id) ?? null;
    if (r) setRequest(r);
    return r;
  }, []);

  const createRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const res = await api.post<{ id: number }>('/mfg/requests', { ...form, product_id: Number(form.product_id), qty_requested: Number(form.qty_requested) });
      await refreshRequest(Number(res.data.id));
      onChanged();
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save the request.')); } finally { setBusy(false); }
  };
  const act = async (action: 'acknowledge' | 'cancel') => {
    if (!request) return;
    setBusy(true); setError('');
    try {
      await api.post(`/mfg/requests/${request.id}/${action}`);
      await refreshRequest(request.id);
      onChanged();
      if (action === 'acknowledge') setStep('chart');
    } catch (err) { setError(getApiErrorMessage(err, 'Could not update the request.')); } finally { setBusy(false); }
  };

  // a chart that already has a batch (opened from the chart list): find it so the batch step opens
  useEffect(() => {
    if (batchId != null || typeof chartId !== 'number' || !['in_production', 'produced', 'closed'].includes(chartStatus ?? '')) return;
    (async () => {
      try {
        const rows = (await api.get<Array<{ id: number; chart_id: number | string }>>('/mfg/batches')).data;
        const b = rows.find((x) => Number(x.chart_id) === chartId);
        if (b) setBatchId(Number(b.id));
      } catch { /* the batch step simply stays unavailable */ }
    })();
  }, [chartId, chartStatus, batchId]);

  const onChartChange = useCallback((c: { id: number; status: string } | null) => { if (c) { setChartId(c.id); setChartStatus(c.status); } }, []);

  const chartReady = chartId != null || request?.status === 'acknowledged' || request?.status === 'closed';
  const steps: Array<{ key: Step; label: string; hint: string; enabled: boolean }> = [
    ...(request || (initialChart == null && initialBatch == null) ? [{ key: 'request' as Step, label: '1. Request', hint: request ? request.status : 'new', enabled: true }] : []),
    { key: 'chart', label: `${request || (initialChart == null && initialBatch == null) ? '2' : '1'}. Preparation chart`, hint: chartStatus ? chartStatus.replace('_', ' ') : 'approve, issue, acknowledge', enabled: chartReady },
    { key: 'batch', label: `${request || (initialChart == null && initialBatch == null) ? '3' : '2'}. Production batch`, hint: 'actuals, lab test, post', enabled: batchId != null },
  ];
  const title = request ? `${request.request_no} - ${request.product_name}` : initialChart != null || initialBatch != null ? 'Production' : 'New production request';

  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 9999, padding: '1rem', overflowY: 'auto' }} onClick={onClose}>
      <div style={{ width: '100%', maxWidth: 1180, margin: 'auto', background: '#f8fafc', borderRadius: 10, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)', padding: '1.25rem', maxHeight: '94dvh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>{title}</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          {steps.map((s) => (
            <button key={s.key} type="button" disabled={!s.enabled} onClick={() => setStep(s.key)} className={step === s.key ? 'btn btn-primary' : 'btn btn-secondary'} style={{ textAlign: 'left', opacity: s.enabled ? 1 : 0.5 }}>
              <div style={{ fontWeight: 700 }}>{s.label}</div>
              <div style={{ fontSize: '0.72rem', fontWeight: 400 }}>{s.hint}</div>
            </button>
          ))}
        </div>
        {error && <ErrorBanner message={error} />}

        {step === 'request' && (request ? (
          <div className="card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 12 }}>
              <div><div style={{ fontSize: '0.78rem', color: '#64748b' }}>Product</div><strong>{request.product_name}</strong></div>
              <div><div style={{ fontSize: '0.78rem', color: '#64748b' }}>Quantity</div><strong>{Number(request.qty_requested).toLocaleString('en-IN')} Lit</strong></div>
              <div><div style={{ fontSize: '0.78rem', color: '#64748b' }}>Date</div><strong>{formatDateDDMMYYYY(request.request_date)}</strong></div>
              <div><div style={{ fontSize: '0.78rem', color: '#64748b' }}>Team</div><strong>{request.team}</strong></div>
              <div><div style={{ fontSize: '0.78rem', color: '#64748b' }}>Status</div><StatusBadge tone={TONE[request.status]}>{request.status}</StatusBadge></div>
            </div>
            {request.remarks && <div style={{ marginBottom: 12, fontSize: '0.88rem' }}>{request.remarks}</div>}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {request.status === 'requested' && <button className="btn btn-primary" disabled={busy} onClick={() => void act('acknowledge')}>Acknowledge and prepare chart</button>}
              {request.status === 'acknowledged' && <button className="btn btn-primary" onClick={() => setStep('chart')}>Prepare chart</button>}
              {(request.status === 'requested' || request.status === 'acknowledged') && !chartId && <button className="btn btn-secondary" disabled={busy} onClick={() => void act('cancel')}>Cancel request</button>}
            </div>
          </div>
        ) : loadingTemplates ? <PageLoader /> : (
          <form className="card" style={{ padding: 16 }} onSubmit={createRequest}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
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
            </div>
          </form>
        ))}

        {step === 'chart' && (
          <PrepChartEditor
            embedded
            chartId={chartId ?? 'new'}
            requestIdParam={request?.id ?? null}
            onSaved={onChanged}
            onChartChange={onChartChange}
            onBatchStarted={(bid) => { setBatchId(bid); setStep('batch'); onChanged(); }}
          />
        )}

        {step === 'batch' && batchId != null && <ProductionBatch embedded batchId={batchId} onSaved={onChanged} />}
      </div>
    </div>
  );
}
