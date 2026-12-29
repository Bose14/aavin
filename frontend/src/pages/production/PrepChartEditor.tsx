import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import type { BadgeTone } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

const CHART_TONE: Record<string, BadgeTone> = { draft: 'grey', submitted: 'amber', approved: 'green', issued: 'indigo', in_production: 'indigo', produced: 'green', closed: 'grey', cancelled: 'red' };

interface Ingredient {
  product_id: number; code: string; name: string; role: 'balancing' | 'free'; qty_uom: 'L' | 'kg';
  snf_mode: 'entered' | 'cream_formula'; default_fat_pct: number | null; default_snf_pct: number | null;
}
interface Template { id: number; product_id: number; product_name: string; batch_sg: number; target_fat_pct: number; target_snf_pct: number; allowance_factor: number; ingredients: Ingredient[] }
interface LineResult { item_id: number | string; sg: number | null; snf_pct: number; qty_kg: number; qty_l: number | null; kg_fat: number; kg_snf: number; is_balancing: boolean }
interface Result {
  target_kg: number; target_kg_fat: number; target_kg_snf: number; reference_kg_fat: number; reference_kg_snf: number; lines: LineResult[];
  balancing_litres: number; total_kg: number; total_kg_fat: number; total_kg_snf: number; result_fat_pct: number; result_snf_pct: number;
  diff_fat: number; diff_snf: number; status: 'OK' | 'ADJUST'; errors: string[]; availability?: Avail[];
}
interface Avail { product_id: number; name: string; unit: 'Lit' | 'KG'; required: number; available: number; short: boolean }
interface Typed { qty: string; fat: string; snf: string }
interface Loaded { id: number; chart_no: string; status: string; version: number; request_id: number | null; product_id: number; chart_date: string; batch_litres: number; batch_sg: number; target_fat_pct: number; target_snf_pct: number; remarks: string | null; issue?: { slip_no: string; acknowledged_at: string | null } | null; lines: Array<{ product_id: number; qty_entered: number | null; fat_pct: number; snf_pct: number }> }

const f = (v: number | null | undefined, dp = 2) => (v == null || Number.isNaN(v) ? '' : v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));

export interface PrepChartEditorProps {
  chartId?: string | number;
  requestIdParam?: number | null;
  onClose?: () => void;
  onSaved?: () => void;
  onBatchStarted?: (batchId: number, chartId: number) => void;
  /** Rendered inside another dialog (the production flow): no overlay of its own and no close buttons. */
  embedded?: boolean;
  /** Told whenever the chart being edited is created or changes status. */
  onChartChange?: (chart: { id: number; status: string } | null) => void;
}

/** Step 3: the preparation chart. The planner types the form fields; every other number is calculated by the server. */
export default function PrepChartEditor(props: PrepChartEditorProps = {}) {
  const { chartId, requestIdParam, onClose, onSaved, onBatchStarted, embedded = false, onChartChange } = props;
  const params = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const isModal = onClose != null || embedded;
  const [modalId, setModalId] = useState<string>(chartId != null ? String(chartId) : (params.id ?? 'new'));
  useEffect(() => {
    if (chartId != null) setModalId(String(chartId));
  }, [chartId]);
  const id = isModal ? modalId : params.id;
  const isNew = id === 'new';
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [productId, setProductId] = useState<number | null>(null);
  const [date, setDate] = useState(getLocalTodayIso());
  const [litres, setLitres] = useState('');
  const [sg, setSg] = useState('');
  const [tFat, setTFat] = useState('');
  const [tSnf, setTSnf] = useState('');
  const [remarks, setRemarks] = useState('');
  const [requestId, setRequestId] = useState<number | null>(null);
  const [typed, setTyped] = useState<Record<number, Typed>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [suggestion, setSuggestion] = useState<{ milk_kg: number; skim_kg: number; smp_kg: number; milk_litres: number; skim_litres: number } | null>(null);

  useEffect(() => { onChartChange?.(loaded ? { id: loaded.id, status: loaded.status } : null); }, [loaded, onChartChange]);
  const template = useMemo(() => templates.find((t) => t.product_id === productId) ?? null, [templates, productId]);
  const readOnly = loaded != null && loaded.status !== 'draft';
  // the product is the one that was asked for: a chart made from a request, or a saved chart, never switches to another product
  const productLocked = !isNew || requestId != null;

  // initial load: templates, then the chart (or a fresh one from the template / a request)
  useEffect(() => {
    (async () => {
      try {
        const t = (await api.get<{ templates: Template[] }>('/mfg/templates')).data.templates;
        setTemplates(t);
        if (!isNew) {
          const c = (await api.get<Loaded>(`/mfg/charts/${id}`)).data;
          setLoaded(c); setProductId(Number(c.product_id)); setDate(c.chart_date); setLitres(String(c.batch_litres)); setSg(String(c.batch_sg));
          setTFat(String(c.target_fat_pct)); setTSnf(String(c.target_snf_pct)); setRemarks(c.remarks ?? ''); setRequestId(c.request_id != null ? Number(c.request_id) : null);
          setTyped(Object.fromEntries(c.lines.map((l) => [l.product_id, { qty: l.qty_entered != null ? String(l.qty_entered) : '', fat: String(l.fat_pct), snf: String(l.snf_pct) }])));
        } else if (t[0]) {
          let pid = t[0].product_id; let qty = '';
          const rq = requestIdParam ?? Number(search.get('request'));
          if (rq) {
            const rows = (await api.get<Array<{ id: number; product_id: number; qty_requested: number }>>('/mfg/requests')).data;
            const r = rows.find((x) => x.id === rq);
            if (r) { pid = r.product_id; qty = String(r.qty_requested); setRequestId(r.id); }
          }
          const tpl = t.find((x) => x.product_id === pid) ?? t[0];
          setProductId(tpl.product_id); setLitres(qty); setSg(String(tpl.batch_sg)); setTFat(String(tpl.target_fat_pct)); setTSnf(String(tpl.target_snf_pct));
        }
      } catch (err) { setError(getApiErrorMessage(err, 'Could not load the chart.')); } finally { setLoading(false); }
    })();
  }, [id, isNew, search, requestIdParam]);

  const body = useCallback(() => ({
    product_id: productId, chart_date: date, request_id: requestId, batch_litres: Number(litres), batch_sg: Number(sg), target_fat_pct: Number(tFat), target_snf_pct: Number(tSnf), remarks,
    version: loaded?.version,
    lines: (template?.ingredients ?? []).map((i) => ({ product_id: i.product_id, qty_entered: i.role === 'balancing' ? null : Number(typed[i.product_id]?.qty || 0), fat_pct: Number(typed[i.product_id]?.fat || i.default_fat_pct || 0), snf_pct: i.snf_mode === 'cream_formula' ? null : Number(typed[i.product_id]?.snf || i.default_snf_pct || 0) })),
  }), [productId, date, requestId, litres, sg, tFat, tSnf, remarks, loaded, template, typed]);

  // live calculation on the server (single source of truth)
  const seq = useRef(0);
  useEffect(() => {
    if (!template || !(Number(litres) > 0)) { setResult(null); return; }
    const mine = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const r = (await api.post<Result>('/mfg/charts/calc', body())).data;
        if (mine === seq.current) { setResult(r); setError(''); }
      } catch (err) { if (mine === seq.current) { setResult(null); setError(getApiErrorMessage(err, 'Could not calculate the chart.')); } }
    }, 300);
    return () => clearTimeout(t);
  }, [template, litres, body]);

  const setT = (pid: number, key: keyof Typed, v: string) => setTyped((s) => ({ ...s, [pid]: { ...({ qty: '', fat: '', snf: '' } as Typed), ...s[pid], [key]: v } }));
  const lineOf = (pid: number) => result?.lines.find((l) => Number(l.item_id) === pid);

  const save = async (then?: 'submit' | 'approve') => {
    setBusy(true); setError('');
    try {
      let cid = loaded?.id ?? null;
      if (!readOnly) {
        const res = cid ? await api.put<{ id: number }>(`/mfg/charts/${cid}`, body()) : await api.post<{ id: number }>('/mfg/charts', body());
        cid = res.data.id;
      }
      if (then && cid) await api.post(`/mfg/charts/${cid}/${then}`);
      if (isNew && cid) {
        if (isModal) {
          setModalId(String(cid));
          const c = (await api.get<Loaded>(`/mfg/charts/${cid}`)).data;
          setLoaded(c);
        } else {
          navigate(`/production/charts/${cid}`, { replace: true });
        }
      } else if (cid) {
        const c = (await api.get<Loaded>(`/mfg/charts/${cid}`)).data;
        setLoaded(c);
      }
      onSaved?.();
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save the chart.')); } finally { setBusy(false); }
  };
  const move = async (action: 'approve' | 'reopen' | 'cancel' | 'issue' | 'acknowledge-issue') => {
    if (!loaded) return;
    setBusy(true); setError('');
    try { await api.post(`/mfg/charts/${loaded.id}/${action}`); setLoaded((await api.get<Loaded>(`/mfg/charts/${loaded.id}`)).data); onSaved?.(); } catch (err) { setError(getApiErrorMessage(err, 'Could not update the chart.')); } finally { setBusy(false); }
  };
  const startBatch = async () => {
    if (!loaded) return;
    setBusy(true);
    try {
      const r = (await api.post<{ id: number }>(`/mfg/charts/${loaded.id}/start`)).data;
      if (onBatchStarted) onBatchStarted(r.id, loaded.id);
      else navigate(`/production/batches/${r.id}`);
    } catch (err) { setError(getApiErrorMessage(err, 'Could not start the batch.')); } finally { setBusy(false); }
  };
  /** One click from the chart to a running batch: save, submit, approve, issue and start, stopping with a message at the first step that is not allowed (for example, only the nominated approver may approve). */
  const quickStart = async () => {
    setBusy(true); setError('');
    let stage = 'draft';
    try {
      let cid = loaded?.id ?? null;
      let status = loaded?.status ?? 'draft';
      if (!readOnly) {
        const res = cid ? await api.put<{ id: number }>(`/mfg/charts/${cid}`, body()) : await api.post<{ id: number }>('/mfg/charts', body());
        cid = res.data.id;
      }
      if (!cid) return;
      if (status === 'draft') { stage = 'submit'; await api.post(`/mfg/charts/${cid}/submit`); status = 'submitted'; }
      if (status === 'submitted') { stage = 'approve'; await api.post(`/mfg/charts/${cid}/approve`); status = 'approved'; }
      if (status === 'approved') { stage = 'issue'; await api.post(`/mfg/charts/${cid}/issue`); status = 'issued'; }
      stage = 'start';
      const r = (await api.post<{ id: number }>(`/mfg/charts/${cid}/start`)).data;
      onSaved?.();
      if (onBatchStarted) onBatchStarted(r.id, cid); else navigate(`/production/batches/${r.id}`);
    } catch (err) {
      setError(getApiErrorMessage(err, `Could not ${stage} the chart.`));
      if (loaded?.id || stage !== 'draft') { try { const id = loaded?.id; if (id) setLoaded((await api.get<Loaded>(`/mfg/charts/${id}`)).data); } catch { /* the buttons below still work */ } }
      onSaved?.();
    } finally { setBusy(false); }
  };
  const suggest = async () => {
    setError('');
    try { setSuggestion((await api.post<NonNullable<typeof suggestion>>('/mfg/charts/suggest', body())).data); } catch (err) { setSuggestion(null); setError(getApiErrorMessage(err, 'Could not work out a suggestion.')); }
  };
  const applySuggestion = () => {
    if (!suggestion || !template) return;
    const skim = template.ingredients.find((i) => i.code === 'SKIM_MILK'); const smp = template.ingredients.find((i) => i.code === 'SMP');
    if (skim) setT(skim.product_id, 'qty', String(Math.round(suggestion.skim_litres)));
    if (smp) setT(smp.product_id, 'qty', String(Math.round(suggestion.smp_kg * 10) / 10));
  };

  if (loading) {
    if (embedded) return <PageLoader />;
    if (isModal) {
      return (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 9999, padding: '1rem', overflowY: 'auto' }} onClick={onClose}>
          <div style={{ width: '100%', maxWidth: 1040, margin: 'auto', background: '#fff', borderRadius: 10, padding: '1.5rem' }} onClick={(e) => e.stopPropagation()}>
            <PageLoader />
          </div>
        </div>
      );
    }
    return <Page><PageLoader /></Page>;
  }
  const dis = readOnly || busy;
  const content = (
    <>
      <PageHeader title={loaded ? `Preparation Chart ${loaded.chart_no}` : 'New Preparation Chart'} subtitle={template ? `${template.product_name} · target ${tFat}% fat / ${tSnf}% SNF` : undefined}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {loaded && <StatusBadge tone={CHART_TONE[loaded.status] ?? 'grey'}>{loaded.status.replace('_', ' ')}</StatusBadge>}
          {isModal && !embedded && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} aria-label="Close">✕</button>
          )}
        </div>
      </PageHeader>
      {error && <ErrorBanner message={error} />}

      <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, padding: 16, marginBottom: 12 }}>
        <label>Product<br /><select className="cell-input l" style={{ width: 190 }} disabled={dis || productLocked} title={productLocked ? 'The product is fixed by the request' : undefined} value={productId ?? ''} onChange={(e) => { const t = templates.find((x) => x.product_id === Number(e.target.value)); if (t) { setProductId(t.product_id); setSg(String(t.batch_sg)); setTFat(String(t.target_fat_pct)); setTSnf(String(t.target_snf_pct)); setTyped({}); } }}>{(productLocked ? templates.filter((t) => t.product_id === productId) : templates).map((t) => <option key={t.product_id} value={t.product_id}>{t.product_name}</option>)}</select></label>
        <label>Date<br /><input type="date" className="cell-input" style={{ width: 140 }} disabled={dis} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Batch (Lit)<br /><input type="number" className="cell-input" disabled={dis} value={litres} onChange={(e) => setLitres(e.target.value)} /></label>
        <label>Batch SG<br /><input type="number" step="0.00001" className="cell-input" disabled={dis} value={sg} onChange={(e) => setSg(e.target.value)} /></label>
        <label>Target fat %<br /><input type="number" step="0.01" className="cell-input" disabled={dis} value={tFat} onChange={(e) => setTFat(e.target.value)} /></label>
        <label>Target SNF %<br /><input type="number" step="0.01" className="cell-input" disabled={dis} value={tSnf} onChange={(e) => setTSnf(e.target.value)} /></label>
        <label style={{ flex: 1, minWidth: 160 }}>Remarks<br /><input className="cell-input l" style={{ width: '100%' }} disabled={dis} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></label>
      </div>

      {result && (
        <div className="card" style={{ padding: 16, marginBottom: 12, display: 'flex', gap: 28, flexWrap: 'wrap', alignItems: 'center' }}>
          <div><div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Whole milk required</div><div style={{ fontSize: '1.9rem', fontWeight: 800, color: 'var(--primary)' }}>{f(result.balancing_litres, 0)} Lit</div></div>
          <div><div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Target weight</div><strong>{f(result.target_kg, 1)} KG</strong></div>
          <div><div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Result fat / SNF</div><strong>{f(result.result_fat_pct, 3)}% / {f(result.result_snf_pct, 3)}%</strong></div>
          <StatusBadge tone={result.status === 'OK' ? 'green' : 'amber'}>{result.status === 'OK' ? 'OK' : 'Adjust'}</StatusBadge>
        </div>
      )}
      {result && result.errors.length > 0 && <ErrorBanner message={result.errors.join(' · ')} />}

      <div className="card" style={{ overflowX: 'auto', marginBottom: 12 }}>
        <table className="data-grid data-grid--tight">
          <thead><tr style={{ background: '#f8fafc' }}>
            {['Ingredient', 'Quantity', 'Fat %', 'SNF %', 'SG', 'Qty (KG)', 'Qty (Lit)', 'Fat (KG)', 'SNF (KG)'].map((h, i) => <th key={h} className={i === 0 ? 'l' : undefined}>{h}</th>)}
          </tr></thead>
          <tbody>
            {template?.ingredients.map((ing) => {
              const r = lineOf(ing.product_id); const t = typed[ing.product_id];
              const bal = ing.role === 'balancing';
              return (
                <tr key={ing.product_id} style={bal ? { background: '#f0f9ff' } : undefined}>
                  <td className="l">{ing.name}{bal ? ' (balancing)' : ''}</td>
                  <td>{bal ? <em style={{ color: 'var(--text-muted)' }}>calculated</em> : <><input type="number" step="any" min="0" className="cell-input" disabled={dis} value={t?.qty ?? ''} onChange={(e) => setT(ing.product_id, 'qty', e.target.value)} /> {ing.qty_uom === 'kg' ? 'KG' : 'Lit'}</>}</td>
                  <td><input type="number" step="any" className="cell-input" disabled={dis} value={t?.fat ?? (ing.default_fat_pct ?? '')} onChange={(e) => setT(ing.product_id, 'fat', e.target.value)} /></td>
                  <td>{ing.snf_mode === 'cream_formula' ? f(r?.snf_pct, 3) : <input type="number" step="any" className="cell-input" disabled={dis} value={t?.snf ?? (ing.default_snf_pct ?? '')} onChange={(e) => setT(ing.product_id, 'snf', e.target.value)} />}</td>
                  <td>{f(r?.sg, 5)}</td><td>{f(r?.qty_kg, 2)}</td><td style={{ fontWeight: bal ? 700 : 400 }}>{f(r?.qty_l, 2)}</td><td>{f(r?.kg_fat, 3)}</td><td>{f(r?.kg_snf, 3)}</td>
                </tr>
              );
            })}
            {result && (
              <>
                <tr style={{ fontWeight: 700, background: '#f8fafc' }}><td className="l">Result</td><td /><td>{f(result.result_fat_pct, 3)}</td><td>{f(result.result_snf_pct, 3)}</td><td /><td>{f(result.total_kg, 2)}</td><td /><td>{f(result.total_kg_fat, 3)}</td><td>{f(result.total_kg_snf, 3)}</td></tr>
                <tr><td className="l">Reference (target × {template?.allowance_factor}%)</td><td colSpan={6} /><td>{f(result.reference_kg_fat, 3)}</td><td>{f(result.reference_kg_snf, 3)}</td></tr>
                <tr style={{ fontWeight: 700 }}><td className="l">DIFF</td><td colSpan={6} /><td style={{ color: result.diff_fat < 0 ? '#b91c1c' : '#15803d' }}>{f(result.diff_fat, 3)}</td><td style={{ color: result.diff_snf < 0 ? '#b91c1c' : '#15803d' }}>{f(result.diff_snf, 3)}</td></tr>
              </>
            )}
          </tbody>
        </table>
      </div>

      {suggestion && !readOnly && (
        <div className="card" style={{ padding: 12, marginBottom: 12, fontSize: '0.88rem' }}>
          Suggested for exactly the target: whole milk <strong>{f(suggestion.milk_litres, 0)} Lit</strong> ({f(suggestion.milk_kg, 1)} KG), skim <strong>{f(suggestion.skim_litres, 0)} Lit</strong> ({f(suggestion.skim_kg, 1)} KG), SMP <strong>{f(suggestion.smp_kg, 1)} KG</strong>.{' '}
          <button className="btn btn-secondary" onClick={applySuggestion}>Use skim and SMP</button>
        </div>
      )}

      {result?.availability?.some((a) => a.short) && (
        <div className="card" style={{ padding: 10, marginBottom: 12, background: '#fffbeb', border: '1px solid #f59e0b', fontSize: '0.86rem' }}>
          <strong>Stock check:</strong>{' '}
          {result.availability.filter((a) => a.short).map((a) => `${a.name} needs ${Math.round(a.required).toLocaleString('en-IN')} ${a.unit}, ${Math.max(0, Math.round(a.available)).toLocaleString('en-IN')} ${a.unit} available`).join('; ')}. You can still save the chart.
        </div>
      )}
      {loaded?.issue && <div style={{ marginBottom: 8, fontSize: '0.86rem' }}>Issue slip {loaded.issue.slip_no}{loaded.issue.acknowledged_at ? ' · acknowledged by production' : ' · waiting for production to acknowledge'}</div>}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {!readOnly && <button className="btn btn-secondary" disabled={busy} onClick={() => void suggest()}>Suggest</button>}
        {!readOnly && <button className="btn btn-secondary" disabled={busy} onClick={() => void save()}>Save draft</button>}
        {(!loaded || ['draft', 'submitted', 'approved'].includes(loaded.status)) && <button className="btn btn-primary" disabled={busy} onClick={() => void quickStart()}>{!loaded || loaded.status === 'draft' ? 'Submit, approve and start batch' : loaded.status === 'submitted' ? 'Approve and start batch' : 'Issue and start batch'}</button>}
        {!readOnly && <button className="btn btn-secondary" disabled={busy} onClick={() => void save('submit')}>Submit only</button>}
        {loaded?.status === 'submitted' && <button className="btn btn-primary" disabled={busy} onClick={() => void move('approve')}>Approve</button>}
        {(loaded?.status === 'submitted' || loaded?.status === 'approved') && <button className="btn btn-secondary" disabled={busy} onClick={() => void move('reopen')}>Reopen</button>}
        {loaded?.status === 'approved' && <button className="btn btn-primary" disabled={busy} onClick={() => void move('issue')}>Issue to production</button>}
        {loaded?.status === 'issued' && !loaded.issue?.acknowledged_at && <button className="btn btn-secondary" disabled={busy} onClick={() => void move('acknowledge-issue')}>Production acknowledges</button>}
        {loaded?.status === 'issued' && <button className="btn btn-primary" disabled={busy} onClick={() => void startBatch()}>Start production batch</button>}
        {loaded && ['draft', 'submitted', 'approved'].includes(loaded.status) && <button className="btn btn-secondary" disabled={busy} onClick={() => void move('cancel')}>Cancel chart</button>}
        <button className="btn btn-secondary" onClick={() => window.print()}>Print</button>
        {isModal && !embedded && <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>}
      </div>
    </>
  );

  if (embedded) return <div>{content}</div>;
  if (isModal) {
    return (
      <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 9999, padding: '1rem', overflowY: 'auto' }} onClick={onClose}>
        <div style={{ width: '100%', maxWidth: 1080, margin: 'auto', background: '#f8fafc', borderRadius: 10, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)', padding: '1.25rem', maxHeight: '92dvh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
          {content}
        </div>
      </div>
    );
  }
  return <Page>{content}</Page>;
}
