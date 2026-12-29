import { useCallback, useEffect, useState } from 'react';
import api from '../lib/api';
import PrepChartEditor from '../pages/production/PrepChartEditor';
import ProductionBatch from '../pages/production/ProductionBatch';

export interface FlowRequest {
  id: number; request_no: string; request_date: string; product_id: number; product_name: string; qty_requested: number;
  uom: string; team: string; remarks: string | null; status: 'requested' | 'acknowledged' | 'cancelled' | 'closed';
  chart_id?: number | null; batch_id?: number | null;
}
type Step = 'chart' | 'batch';

export interface ProductionFlowDialogProps {
  /** An old request that has no chart yet: the chart starts from it. (New work starts straight from the chart.) */
  request?: FlowRequest | null;
  /** Open from a preparation chart (a chart with no request, or "new" for a fresh chart with no request). */
  chartId?: number | 'new' | null;
  /** Open from a production batch. */
  batchId?: number | null;
  /** The step to show first; by default the furthest step that exists. */
  startStep?: Step;
  /** The status of the chart being opened, when the list already knows it: lets a chart that is in production find its batch and open on the batch step. */
  chartStatusHint?: string | null;
  onClose: () => void;
  /** Something was saved: the page behind should reload its list. */
  onChanged: () => void;
}

/**
 * The whole production process for one product in one dialog: the preparation chart (product, litres, target fat and SNF,
 * approval, issue to production) and the production batch (actuals, lab test, posting to stock). It works for any product
 * that has a preparation template; nothing here is specific to one product.
 */
export default function ProductionFlowDialog({ request: initialRequest, chartId: initialChart, batchId: initialBatch, startStep, chartStatusHint, onClose, onChanged }: ProductionFlowDialogProps) {
  const request = initialRequest ?? null;
  const [chartId, setChartId] = useState<number | 'new' | null>(initialChart ?? initialRequest?.chart_id ?? (initialBatch == null ? 'new' : null));
  const [chartStatus, setChartStatus] = useState<string | null>(chartStatusHint ?? null);
  const [batchId, setBatchId] = useState<number | null>(initialBatch ?? initialRequest?.batch_id ?? null);
  const [step, setStep] = useState<Step>(() => startStep ?? (initialBatch ?? initialRequest?.batch_id ? 'batch' : 'chart'));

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

  const steps: Array<{ key: Step; label: string; hint: string; enabled: boolean }> = [
    { key: 'chart', label: '1. Preparation chart', hint: chartStatus ? chartStatus.replace('_', ' ') : 'plan, approve, start batch', enabled: true },
    { key: 'batch', label: '2. Production batch and stock', hint: 'actuals, lab test, add to stock', enabled: batchId != null },
  ];
  const title = request ? `${request.request_no} - ${request.product_name}` : initialChart != null && initialChart !== 'new' || initialBatch != null ? 'Production' : 'New production';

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
        {step === 'chart' && batchId != null && chartStatus === 'in_production' && (
          <div className="card form-bar" style={{ marginBottom: 12 }}>
            <span>This chart is in production, so it is read-only. Enter the actual quantities, lab test and add to stock in step 2.</span>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setStep('batch')}>Go to step 2</button>
          </div>
        )}
        {step === 'chart' && (
          <PrepChartEditor
            embedded
            chartId={chartId ?? 'new'}
            requestIdParam={request?.id ?? null}
            onSaved={onChanged}
            onChartChange={onChartChange}
            // the chart saved by the one-click start is not known to this dialog yet: remember it, so "1. Preparation chart" opens it again (not a blank new chart)
            onBatchStarted={(bid, cid) => { setBatchId(bid); setChartId(cid); setChartStatus('in_production'); setStep('batch'); onChanged(); }}
          />
        )}

        {step === 'batch' && batchId != null && <ProductionBatch embedded batchId={batchId} onSaved={onChanged} />}
        {step === 'batch' && batchId == null && <p style={{ margin: 0 }}>Opening the production batch...</p>}
      </div>
    </div>
  );
}
