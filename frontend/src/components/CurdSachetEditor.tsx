import { useCallback, useEffect, useRef, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso, formatNumber as n } from '../lib/format';
import { ConfirmDialog, ErrorBanner, StatusBadge } from './UiPrimitives';
import { PageLoader } from './LoadingSpinner';

interface Size { size_g: number; sachet_name: string; film_name: string; film_g: number }
interface Setup { milks: Array<{ id: number; name: string; stock_l: number }>; sizes: Size[]; loss_pct: number }
interface Line { size_g: number; nos: number; kg: number; film_kg: number; film_std_kg: number; film_loss_pct: number | null }
interface Result {
  sg: number; lines: Line[]; total_nos: number; total_kg: number; back_kg: number; back_l: number; issued_l: number; diff_l: number; yield_pct: number | null;
  film_kg: number; film_std_kg: number; film_loss_pct: number | null; errors: string[];
}
interface Loaded { id: number; no: string; status: string; entry_date: string; milk_id: number; milk_l: number; lines: Array<{ size_g: number; nos: number; film_kg: number }>; remarks: string }
interface Typed { nos: string; film: string }

const txt = (v: number) => (v ? String(v) : '');

/**
 * Curd sachet production entry: the sachets made of each size, the film used, and the curd milk issued. The milk worked back from the
 * sachets and the film standard are shown against what was used; "Save and add to stock" posts milk out, sachets in and film used.
 */
export default function CurdSachetEditor({ entryId, onClose, onSaved }: { entryId: number | null; onClose: () => void; onSaved: () => void }) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [date, setDate] = useState(getLocalTodayIso());
  const [milk, setMilk] = useState('');
  const [milkId, setMilkId] = useState<number | null>(null);
  const [typed, setTyped] = useState<Record<number, Typed>>({});
  const [remarks, setRemarks] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // the id of the draft once it is saved: saving again changes that draft, it never makes another one
  const [savedId, setSavedId] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [removing, setRemoving] = useState(false);
  const inFlight = useRef(false);
  const readOnly = loaded?.status === 'confirmed';

  useEffect(() => {
    (async () => {
      try {
        const s = (await api.get<Setup>('/mfg/curd-sachets/setup')).data;
        setSetup(s);
        // the curd with the most stock is offered first
        const fullest = [...s.milks].sort((a, b) => b.stock_l - a.stock_l)[0];
        if (entryId == null) setMilkId(fullest?.id ?? null);
        if (entryId != null) {
          const c = (await api.get<Loaded>(`/mfg/curd-sachets/${entryId}`)).data;
          setLoaded(c);
          // a draft saved against a curd that has nothing in stock moves to the curd that has
          const emptyDraft = c.status === 'open' && !((s.milks.find((m) => m.id === c.milk_id)?.stock_l ?? 0) > 0) && (fullest?.stock_l ?? 0) > 0;
          setMilkId(emptyDraft ? fullest.id : c.milk_id);
          if (emptyDraft) setNote(`There is no stock in the curd this draft was saved with, so ${fullest.name} is chosen now.`); setDate(c.entry_date); setMilk(txt(c.milk_l)); setRemarks(c.remarks ?? '');
          setTyped(Object.fromEntries(c.lines.map((l) => [l.size_g, { nos: txt(l.nos), film: txt(l.film_kg) }])));
        }
      } catch (err) { setError(getApiErrorMessage(err, 'Could not load the sachet entry.')); } finally { setLoading(false); }
    })();
  }, [entryId]);

  const body = useCallback(() => ({
    entry_date: date, remarks, milk_id: milkId, milk_l: milk,
    lines: Object.entries(typed).map(([g, t]) => ({ size_g: Number(g), nos: t.nos, film_kg: t.film })),
  }), [date, remarks, milkId, milk, typed]);

  useEffect(() => {
    if (!setup) return;
    const t = setTimeout(() => { api.post<Result>('/mfg/curd-sachets/preview', body()).then((r) => setResult(r.data)).catch(() => setResult(null)); }, 300);
    return () => clearTimeout(t);
  }, [setup, body]);

  const setT = (g: number, k: keyof Typed, v: string) => setTyped((cur) => ({ ...cur, [g]: { ...(cur[g] ?? { nos: '', film: '' }), [k]: v } }));
  const lineOf = (g: number) => result?.lines.find((l) => l.size_g === g);
  const dis = busy || readOnly;
  const curd = setup?.milks.find((m) => m.id === milkId);
  const canSave = !busy && !!result && result.errors.length === 0;

  const save = async (post: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(''); setNote('');
    try {
      const id = savedId ?? loaded?.id ?? entryId;
      const r = id ? await api.put<{ id: number }>(`/mfg/curd-sachets/${id}`, body()) : await api.post<{ id: number }>('/mfg/curd-sachets', body());
      setSavedId(r.data.id);
      if (post) { await api.post(`/mfg/curd-sachets/${r.data.id}/confirm`); onSaved(); onClose(); return; }
      onSaved(); setNote('Draft saved. Saving again changes the same entry.');
    } catch (err) { setError(getApiErrorMessage(err, post ? 'Could not add to stock.' : 'Could not save.')); } finally { inFlight.current = false; setBusy(false); }
  };

  const remove = async () => {
    const id = savedId ?? loaded?.id ?? entryId;
    if (!id) return;
    setBusy(true); setError('');
    try { await api.delete(`/mfg/curd-sachets/${id}`); onSaved(); onClose(); } catch (err) { setError(getApiErrorMessage(err, 'Could not delete the entry.')); setRemoving(false); } finally { setBusy(false); }
  };

  const tone = (v: number | null) => (v == null ? undefined : v < 0 || v > 3 ? '#b91c1c' : '#15803d');

  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 9999, padding: '1rem', overflowY: 'auto' }} onClick={onClose}>
      <div style={{ width: '100%', maxWidth: 900, margin: 'auto', background: '#f8fafc', borderRadius: 10, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)', padding: '1.25rem', maxHeight: '92dvh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>{loaded ? `Curd sachets ${loaded.no}` : savedId ? 'Curd sachet entry (draft)' : 'New curd sachet entry'}</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {loaded && <StatusBadge tone={loaded.status === 'confirmed' ? 'green' : 'amber'}>{loaded.status}</StatusBadge>}
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} aria-label="Close">✕</button>
          </div>
        </div>
        {error && <ErrorBanner message={error} />}
        {note && <div role="status" style={{ marginBottom: 10, color: '#15803d', fontSize: '0.9rem' }}>{note}</div>}
        {loading || !setup ? (error ? null : <PageLoader />) : (
          <>
            <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, padding: 16, marginBottom: 12 }}>
              <label>Date<br /><input type="date" className="cell-input" style={{ width: 140 }} disabled={dis} value={date} onChange={(e) => setDate(e.target.value)} /></label>
              <label>Curd from<br /><select className="cell-input l" style={{ width: 190 }} disabled={dis} value={milkId ?? ''} onChange={(e) => setMilkId(Number(e.target.value))}>
                {setup.milks.map((m) => <option key={m.id} value={m.id}>{m.name} ({n(m.stock_l, 1)} Lit)</option>)}
              </select></label>
              <label>Curd issued (Lit)<br /><input type="number" step="any" min="0" className="cell-input" style={{ width: 140 }} disabled={dis} value={milk} onChange={(e) => setMilk(e.target.value)} /></label>
              <label style={{ flex: 1, minWidth: 160 }}>Remarks<br /><input className="cell-input l" style={{ width: '100%' }} disabled={dis} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></label>
              {!loaded && <div style={{ alignSelf: 'flex-end', fontSize: '0.85rem', color: 'var(--text-muted)' }}>In stock: <strong>{n(curd?.stock_l ?? 0, 1)} Lit</strong></div>}
            </div>

            <div className="card" style={{ overflowX: 'auto', marginBottom: 12 }}>
              <table className="data-grid data-grid--tight">
                <thead><tr style={{ background: '#f8fafc' }}>
                  {['Size', 'Sachets made (Nos)', 'Weight (KG)', 'Film used (KG)', 'Film standard (KG)', 'Film loss %'].map((h, i) => <th key={h} className={i === 0 ? 'l' : undefined}>{h}</th>)}
                </tr></thead>
                <tbody>
                  {setup.sizes.map((s) => {
                    const t = typed[s.size_g] ?? { nos: '', film: '' }; const l = lineOf(s.size_g);
                    return (
                      <tr key={s.size_g}>
                        <td className="l">{s.size_g} g <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>({n(s.film_g, 3)} g film each)</span></td>
                        <td><input type="number" step="1" min="0" className="cell-input" disabled={dis} value={t.nos} onChange={(e) => setT(s.size_g, 'nos', e.target.value)} /></td>
                        <td>{l ? n(l.kg, 2) : ''}</td>
                        <td><input type="number" step="any" min="0" className="cell-input" disabled={dis} value={t.film} onChange={(e) => setT(s.size_g, 'film', e.target.value)} /></td>
                        <td>{l ? n(l.film_std_kg, 3) : ''}</td>
                        <td style={{ color: tone(l?.film_loss_pct ?? null) }}>{l?.film_loss_pct == null ? '' : `${n(l.film_loss_pct, 2)}%`}</td>
                      </tr>
                    );
                  })}
                  {result && (
                    <tr style={{ fontWeight: 700, background: '#f8fafc' }}>
                      <td className="l">Total</td><td>{n(result.total_nos, 0)}</td><td>{n(result.total_kg, 2)}</td><td>{n(result.film_kg, 3)}</td><td>{n(result.film_std_kg, 3)}</td>
                      <td style={{ color: tone(result.film_loss_pct) }}>{result.film_loss_pct == null ? '' : `${n(result.film_loss_pct, 2)}%`}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {result && result.errors.length > 0 && !(result.total_nos === 0 && !milk) && <ErrorBanner message={result.errors.join(' · ')} />}
            {result && result.total_nos > 0 && (
              <div className="card" style={{ padding: 16, marginBottom: 12, display: 'flex', gap: 28, flexWrap: 'wrap', alignItems: 'center' }}>
                <div><div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Milk worked back (SG {n(result.sg, 4)}, loss {n(setup.loss_pct, 1)}%)</div><strong>{n(result.back_kg, 1)} KG / {n(result.back_l, 1)} Lit</strong></div>
                <div><div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Milk issued</div><strong>{n(result.issued_l, 1)} Lit</strong></div>
                <div><div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Difference (issued - worked back)</div><strong style={{ color: result.diff_l < 0 ? '#b91c1c' : '#15803d' }}>{n(result.diff_l, 1)} Lit</strong></div>
                <div><div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Yield / loss %</div><strong>{result.yield_pct == null ? '' : `${n(result.yield_pct, 2)}%`}</strong></div>
              </div>
            )}
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: 10 }}>
              The milk is worked back from the sachets (sachet KG / (1 - loss), then / SG). A negative difference means less milk was issued than the sachets need. Film standards, SG and loss are set in Unit Setup (Curd sachets).
              Adding to stock takes the milk from {curd?.name ?? 'the curd chosen'}, adds the sachets and takes the film of each size from its stock.
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {!readOnly && <button className="btn btn-secondary" disabled={!canSave} onClick={() => void save(false)}>Save draft</button>}
              {!readOnly && <button className="btn btn-primary" disabled={!canSave} onClick={() => void save(true)}>Save and add to stock</button>}
              {!readOnly && (savedId ?? loaded?.id ?? entryId) != null && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setRemoving(true)}>Delete draft</button>}
              <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
            </div>
            <ConfirmDialog open={removing} title="Delete draft" message="Delete this draft? It has not been added to stock." confirmLabel="Delete" cancelLabel="Keep" danger loading={busy} onConfirm={() => void remove()} onCancel={() => setRemoving(false)} />
          </>
        )}
      </div>
    </div>
  );
}
