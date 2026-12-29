import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, formatNumber as n } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface Line { product_id: number; name: string; qty_uom: string; is_balancing: boolean; chart_kg: number; actual_entered: number; fat_pct: number; snf_pct: number; actual_kg: number; actual_l: number; kg_fat: number; kg_snf: number; deviation_kg: number; reason: string | null }
interface Lab { id: number; stage: string; fat_pct: number; snf_pct: number; sample_qty_l: number }
interface Batch {
  id: number; batch_no: string; chart_no: string; chart_date: string | null; product_name: string; status: string; team: string | null; remarks: string | null;
  tolerance_kg: number; norm_pct: number; lines: Line[]; lab: Lab[];
  in_kg: number | null; out_kg: number | null; out_l: number | null; out_fat_pct: number | null; out_snf_pct: number | null; out_source: string | null;
  loss_fat: number | null; loss_snf: number | null; loss_fat_pct: number | null; loss_snf_pct: number | null; sample_l: number | null;
  chart_result: { result_fat_pct: number; result_snf_pct: number } | null;
}
interface Edit { actual: string; fat: string; snf: string; reason: string }

export interface ProductionBatchProps {
  batchId?: string | number;
  onClose?: () => void;
  onSaved?: () => void;
  /** Rendered inside another dialog (the production flow): no overlay of its own and no close buttons. */
  embedded?: boolean;
}

/** Steps 5 to 7: actual quantities against the chart, the post-production lab test, and posting to stock. */
export default function ProductionBatch(props: ProductionBatchProps = {}) {
  const { batchId, onClose, onSaved, embedded = false } = props;
  const params = useParams();
  const id = batchId != null ? String(batchId) : params.id;
  const isModal = onClose != null || embedded;
  const [b, setB] = useState<Batch | null>(null);
  const [edit, setEdit] = useState<Record<number, Edit>>({});
  const [lab, setLab] = useState({ fat_pct: '', snf_pct: '', sample_qty_l: '' });
  const [team, setTeam] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const apply = (d: Batch) => {
    setB(d); setTeam(d.team ?? '');
    setEdit(Object.fromEntries(d.lines.map((l) => [l.product_id, { actual: String(l.actual_entered ?? ''), fat: String(l.fat_pct ?? ''), snf: String(l.snf_pct ?? ''), reason: l.reason ?? '' }])));
  };
  const load = useCallback(async () => {
    try { apply((await api.get<Batch>(`/mfg/batches/${id}`)).data); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the batch.')); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  if (!b) {
    if (embedded) return error ? <ErrorBanner message={error} /> : <PageLoader />;
    if (isModal) {
      return (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 9999, padding: '1rem', overflowY: 'auto' }} onClick={onClose}>
          <div style={{ width: '100%', maxWidth: 1040, margin: 'auto', background: '#fff', borderRadius: 10, padding: '1.5rem' }} onClick={(e) => e.stopPropagation()}>
            {error ? <ErrorBanner message={error} /> : <PageLoader />}
          </div>
        </div>
      );
    }
    return <Page>{error ? <ErrorBanner message={error} /> : <PageLoader />}</Page>;
  }
  const open = b.status === 'open';
  const set = (pid: number, k: keyof Edit, v: string) => setEdit({ ...edit, [pid]: { ...edit[pid], [k]: v } });
  const save = async () => {
    setBusy(true);
    try {
      apply((await api.put<Batch>(`/mfg/batches/${b.id}`, { team, lines: b.lines.map((l) => ({ product_id: l.product_id, actual: Number(edit[l.product_id]?.actual || 0), fat_pct: Number(edit[l.product_id]?.fat || 0), snf_pct: Number(edit[l.product_id]?.snf || 0), reason: edit[l.product_id]?.reason })) })).data);
      setError('');
      onSaved?.();
      return true;
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save.')); return false; } finally { setBusy(false); }
  };
  const addLab = async () => {
    if (!(await save())) return;
    setBusy(true);
    try { apply((await api.post<Batch>(`/mfg/batches/${b.id}/lab`, { stage: 'post', ...lab })).data); setLab({ fat_pct: '', snf_pct: '', sample_qty_l: '' }); setError(''); onSaved?.(); } catch (err) { setError(getApiErrorMessage(err, 'Could not save the test.')); } finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!(await save())) return;
    setBusy(true);
    try { await api.post(`/mfg/batches/${b.id}/confirm`); await load(); setError(''); onSaved?.(); } catch (err) { setError(getApiErrorMessage(err, 'Could not post the batch.')); } finally { setBusy(false); }
  };
  const tol = b.tolerance_kg;
  const content = (
    <>
      <PageHeader title={`${b.batch_no} - ${b.product_name}`} subtitle={`Chart ${b.chart_no}`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <StatusBadge tone={open ? 'amber' : 'green'}>{b.status}</StatusBadge>
          {isModal && !embedded && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} aria-label="Close">✕</button>
          )}
        </div>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <div className="card" style={{ overflowX: 'auto', marginBottom: 16 }}>
        <table className="data-grid data-grid--tight">
          <thead><tr style={{ background: '#f8fafc' }}>{['Ingredient', 'Chart KG', 'Actual', 'Fat %', 'SNF %', 'Actual KG', 'Actual Lit', 'Fat KG', 'SNF KG', 'Diff KG', 'Reason'].map((h, i) => <th key={h} className={i === 0 || i === 10 ? 'l' : undefined}>{h}</th>)}</tr></thead>
          <tbody>
            {b.lines.map((l) => {
              const e = edit[l.product_id] ?? { actual: '', fat: '', snf: '', reason: '' };
              const big = Math.abs(l.deviation_kg) > tol;
              return (
                <tr key={l.product_id}>
                  <td className="l">{l.name}{l.is_balancing ? ' (whole milk)' : ''}</td><td>{n(l.chart_kg, 1)}</td>
                  <td>{open ? <input className="cell-input" inputMode="decimal" value={e.actual} onChange={(x) => set(l.product_id, 'actual', x.target.value)} /> : n(l.actual_entered, 1)} <small>{l.qty_uom === 'L' ? 'Lit' : 'KG'}</small></td>
                  <td>{open ? <input className="cell-input" style={{ width: 70 }} inputMode="decimal" value={e.fat} onChange={(x) => set(l.product_id, 'fat', x.target.value)} /> : n(l.fat_pct, 2)}</td>
                  <td>{open ? <input className="cell-input" style={{ width: 70 }} inputMode="decimal" value={e.snf} onChange={(x) => set(l.product_id, 'snf', x.target.value)} /> : n(l.snf_pct, 2)}</td>
                  <td>{n(l.actual_kg, 1)}</td><td>{n(l.actual_l, 1)}</td><td>{n(l.kg_fat, 2)}</td><td>{n(l.kg_snf, 2)}</td>
                  <td style={{ color: big ? '#b91c1c' : undefined, fontWeight: big ? 700 : 400 }}>{n(l.deviation_kg, 1)}</td>
                  <td className="l">{open ? <input className="cell-input l" style={{ width: 170, borderColor: big && !e.reason ? '#dc2626' : undefined }} placeholder={big ? 'Reason required' : ''} value={e.reason} onChange={(x) => set(l.product_id, 'reason', x.target.value)} /> : (l.reason ?? '')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div style={{ padding: '6px 10px', fontSize: '0.8rem', color: 'var(--muted, #64748b)' }}>Press Save to refresh the calculated columns. A reason is needed when the difference is more than {tol} KG.</div>
      </div>

      {open && (
        <div className="card" style={{ padding: 12, marginBottom: 16 }}>
          <strong>Post-production lab test</strong>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
            <input className="cell-input" inputMode="decimal" placeholder="Fat %" value={lab.fat_pct} onChange={(e) => setLab({ ...lab, fat_pct: e.target.value })} />
            <input className="cell-input" inputMode="decimal" placeholder="SNF %" value={lab.snf_pct} onChange={(e) => setLab({ ...lab, snf_pct: e.target.value })} />
            <input className="cell-input" inputMode="decimal" placeholder="Sample Lit" value={lab.sample_qty_l} onChange={(e) => setLab({ ...lab, sample_qty_l: e.target.value })} />
            <button className="btn btn-secondary" disabled={busy || !lab.fat_pct || !lab.snf_pct} onClick={() => void addLab()}>Add test</button>
          </div>
          {b.lab.map((x) => <div key={x.id} style={{ marginTop: 6, fontSize: '0.85rem' }}>Fat {n(x.fat_pct, 2)}% · SNF {n(x.snf_pct, 2)}% · sample {n(x.sample_qty_l, 2)} Lit</div>)}
          {b.lab.length === 0 && b.chart_result && <div style={{ marginTop: 6, fontSize: '0.85rem', color: '#92400e' }}>No lab test yet. Posting would use the chart result ({n(b.chart_result.result_fat_pct, 2)} / {n(b.chart_result.result_snf_pct, 2)}).</div>}
        </div>
      )}

      {!open && (
        <div className="card" style={{ padding: 12, marginBottom: 16 }}>
          <strong>Result</strong>
          <div style={{ marginTop: 6, fontSize: '0.9rem', lineHeight: 1.7 }}>
            Input {n(b.in_kg)} KG → produced {n(b.out_kg)} KG ({n(b.out_l)} Lit) at fat {n(b.out_fat_pct, 2)}% / SNF {n(b.out_snf_pct, 2)}% ({b.out_source === 'lab' ? 'lab test' : 'chart'}).<br />
            Fat loss/gain {n(b.loss_fat, 2)} KG ({n(b.loss_fat_pct, 2)}%) · SNF loss/gain {n(b.loss_snf, 2)} KG ({n(b.loss_snf_pct, 2)}%) · norm {n(b.norm_pct, 2)}%. Lab sample {n(b.sample_l, 1)} Lit.
          </div>
        </div>
      )}

      {open && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input className="cell-input l" style={{ width: 180 }} placeholder="Team" value={team} onChange={(e) => setTeam(e.target.value)} />
          <button className="btn btn-secondary" disabled={busy} onClick={() => void save()}>Save</button>
          <span style={{ fontSize: '0.85rem', color: 'var(--muted, #64748b)' }}>Posts to stock on the chart date {b.chart_date ? formatDateDDMMYYYY(b.chart_date) : ''}</span>
          <button className="btn btn-primary" disabled={busy} onClick={() => void confirm()}>Confirm and add to stock</button>
          {isModal && !embedded && <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>}
        </div>
      )}
    </>
  );

  if (embedded) return <div>{content}</div>;
  if (isModal) {
    return (
      <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 9999, padding: '1rem', overflowY: 'auto' }} onClick={onClose}>
        <div style={{ width: '100%', maxWidth: 1120, margin: 'auto', background: '#f8fafc', borderRadius: 10, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)', padding: '1.25rem', maxHeight: '92dvh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
          {content}
        </div>
      </div>
    );
  }
  return <Page>{content}</Page>;
}
