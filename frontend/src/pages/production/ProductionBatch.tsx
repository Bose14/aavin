import { DeliteBack } from '../../components/DeliteBack';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface Line { product_id: number; name: string; qty_uom: string; is_balancing: boolean; chart_kg: number; actual_entered: number; fat_pct: number; snf_pct: number; actual_kg: number; actual_l: number; kg_fat: number; kg_snf: number; deviation_kg: number; reason: string | null }
interface Lab { id: number; stage: string; fat_pct: number; snf_pct: number; sample_qty_l: number }
interface Batch {
  id: number; batch_no: string; chart_no: string; product_name: string; status: string; team: string | null; remarks: string | null;
  tolerance_kg: number; norm_pct: number; lines: Line[]; lab: Lab[];
  in_kg: number | null; out_kg: number | null; out_l: number | null; out_fat_pct: number | null; out_snf_pct: number | null; out_source: string | null;
  loss_fat: number | null; loss_snf: number | null; loss_fat_pct: number | null; loss_snf_pct: number | null; sample_l: number | null;
  chart_result: { result_fat_pct: number; result_snf_pct: number } | null;
}
interface Edit { actual: string; fat: string; snf: string; reason: string }
const cell = { padding: '6px 8px', borderBottom: '1px solid var(--border)', textAlign: 'right' as const, whiteSpace: 'nowrap' as const };
const left = { ...cell, textAlign: 'left' as const };
const box = { height: 30, padding: '0 6px', border: '1px solid var(--border)', borderRadius: 6, width: 90, textAlign: 'right' as const };
const n = (v: number | null | undefined, dp = 0) => (v == null ? '-' : Number(v).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }));

/** Steps 5 to 7: actual quantities against the chart, the post-production lab test, and posting to stock. */
export default function ProductionBatch() {
  const { id } = useParams();
  const [b, setB] = useState<Batch | null>(null);
  const [edit, setEdit] = useState<Record<number, Edit>>({});
  const [lab, setLab] = useState({ fat_pct: '', snf_pct: '', sample_qty_l: '' });
  const [date, setDate] = useState(getLocalTodayIso());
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
  if (!b) return <Page><DeliteBack />{error ? <ErrorBanner message={error} /> : <LoadingSpinner />}</Page>;
  const open = b.status === 'open';
  const set = (pid: number, k: keyof Edit, v: string) => setEdit({ ...edit, [pid]: { ...edit[pid], [k]: v } });
  const save = async () => {
    setBusy(true);
    try {
      apply((await api.put<Batch>(`/mfg/batches/${b.id}`, { team, lines: b.lines.map((l) => ({ product_id: l.product_id, actual: Number(edit[l.product_id]?.actual || 0), fat_pct: Number(edit[l.product_id]?.fat || 0), snf_pct: Number(edit[l.product_id]?.snf || 0), reason: edit[l.product_id]?.reason })) })).data);
      setError('');
      return true;
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save.')); return false; } finally { setBusy(false); }
  };
  const addLab = async () => {
    if (!(await save())) return;
    setBusy(true);
    try { apply((await api.post<Batch>(`/mfg/batches/${b.id}/lab`, { stage: 'post', ...lab })).data); setLab({ fat_pct: '', snf_pct: '', sample_qty_l: '' }); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not save the test.')); } finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!(await save())) return;
    setBusy(true);
    try { await api.post(`/mfg/batches/${b.id}/confirm`, { date }); await load(); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not post the batch.')); } finally { setBusy(false); }
  };
  const tol = b.tolerance_kg;
  return (
    <Page><DeliteBack />
      <PageHeader title={`${b.batch_no} - ${b.product_name}`} subtitle={`Chart ${b.chart_no}`}>
        <StatusBadge tone={open ? 'amber' : 'green'}>{b.status}</StatusBadge>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <div className="card" style={{ overflowX: 'auto', marginBottom: 16 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
          <thead><tr style={{ background: '#f8fafc' }}>{['Ingredient', 'Chart KG', 'Actual', 'Fat %', 'SNF %', 'Actual KG', 'Actual Lit', 'Fat KG', 'SNF KG', 'Diff KG', 'Reason'].map((h, i) => <th key={h} style={{ ...(i === 0 || i === 10 ? left : cell), fontWeight: 700 }}>{h}</th>)}</tr></thead>
          <tbody>
            {b.lines.map((l) => {
              const e = edit[l.product_id] ?? { actual: '', fat: '', snf: '', reason: '' };
              const big = Math.abs(l.deviation_kg) > tol;
              return (
                <tr key={l.product_id}>
                  <td style={left}>{l.name}{l.is_balancing ? ' (whole milk)' : ''}</td><td style={cell}>{n(l.chart_kg, 1)}</td>
                  <td style={cell}>{open ? <input style={box} inputMode="decimal" value={e.actual} onChange={(x) => set(l.product_id, 'actual', x.target.value)} /> : n(l.actual_entered, 1)} <small>{l.qty_uom === 'L' ? 'Lit' : 'KG'}</small></td>
                  <td style={cell}>{open ? <input style={{ ...box, width: 70 }} inputMode="decimal" value={e.fat} onChange={(x) => set(l.product_id, 'fat', x.target.value)} /> : n(l.fat_pct, 2)}</td>
                  <td style={cell}>{open ? <input style={{ ...box, width: 70 }} inputMode="decimal" value={e.snf} onChange={(x) => set(l.product_id, 'snf', x.target.value)} /> : n(l.snf_pct, 2)}</td>
                  <td style={cell}>{n(l.actual_kg, 1)}</td><td style={cell}>{n(l.actual_l, 1)}</td><td style={cell}>{n(l.kg_fat, 2)}</td><td style={cell}>{n(l.kg_snf, 2)}</td>
                  <td style={{ ...cell, color: big ? '#b91c1c' : undefined, fontWeight: big ? 700 : 400 }}>{n(l.deviation_kg, 1)}</td>
                  <td style={left}>{open ? <input style={{ ...box, width: 170, textAlign: 'left', borderColor: big && !e.reason ? '#dc2626' : undefined }} placeholder={big ? 'Reason required' : ''} value={e.reason} onChange={(x) => set(l.product_id, 'reason', x.target.value)} /> : (l.reason ?? '')}</td>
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
            <input style={box} inputMode="decimal" placeholder="Fat %" value={lab.fat_pct} onChange={(e) => setLab({ ...lab, fat_pct: e.target.value })} />
            <input style={box} inputMode="decimal" placeholder="SNF %" value={lab.snf_pct} onChange={(e) => setLab({ ...lab, snf_pct: e.target.value })} />
            <input style={box} inputMode="decimal" placeholder="Sample Lit" value={lab.sample_qty_l} onChange={(e) => setLab({ ...lab, sample_qty_l: e.target.value })} />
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
          <input style={{ ...box, width: 180, textAlign: 'left' }} placeholder="Team" value={team} onChange={(e) => setTeam(e.target.value)} />
          <button className="btn btn-secondary" disabled={busy} onClick={() => void save()}>Save</button>
          <input style={{ ...box, width: 140 }} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <button className="btn btn-primary" disabled={busy} onClick={() => void confirm()}>Confirm and post to stock</button>
        </div>
      )}
    </Page>
  );
}
