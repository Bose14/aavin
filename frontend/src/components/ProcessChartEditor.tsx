import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso, formatNumber as n } from '../lib/format';
import { ErrorBanner, StatusBadge } from './UiPrimitives';
import { PageLoader } from './LoadingSpinner';

export interface ProcOutput { product_id: number; code: string; name: string; role: 'typed' | 'balancing'; qty_uom: 'L' | 'kg'; snf_mode: 'entered' | 'formula' }
export interface ProcProduct { product_id: number; name: string; unit: string; outputs: ProcOutput[] }
interface Lot { qty_l: number | null; qty_kg: number; fat_pct: number; snf_pct: number; sg: number; kg_fat: number; kg_snf: number }
interface Line {
  lots: Lot[]; product_id: number; role: 'typed' | 'balancing'; uom: 'L' | 'kg'; qty_l: number | null; qty_kg: number; fat_pct: number; snf_pct: number; sg: number; kg_fat: number; kg_snf: number; from_balance: boolean;
}
interface Result {
  in_l: number | null; in_kg: number; in_sg: number; in_kg_fat: number; in_kg_snf: number; lines: Line[]; out_kg: number; out_kg_fat: number; out_kg_snf: number;
  loss_kg: number; loss_kg_fat: number; loss_kg_snf: number; status: 'OK' | 'Adjust'; errors: string[];
}
interface Typed { qty: string; fat: string; snf: string }
interface Loaded { id: number; no: string; status: string; entry_date: string; product_id: number; input: { qty: number; fat_pct: number; snf_pct: number }; lines: Array<{ product_id: number; qty: number; fat_pct: number | null; snf_pct: number | null }>; remarks: string }

const MAX_LOTS = 5;
const blankLot = (): Typed => ({ qty: '', fat: '', snf: '' });
const txt = (v: number | null | undefined) => (v == null ? '' : String(v));

/**
 * Process chart: pick the product to split, its template loads below (the products obtained), enter the quantities, and when it
 * balances post it to stock. The same flow as the preparation chart, for one product made into several.
 */
export default function ProcessChartEditor({ chartId, onClose, onSaved }: { chartId: number | null; onClose: () => void; onSaved: () => void }) {
  const [products, setProducts] = useState<ProcProduct[]>([]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [productId, setProductId] = useState<number | null>(null);
  const [date, setDate] = useState(getLocalTodayIso());
  const [qty, setQty] = useState(''); const [fat, setFat] = useState(''); const [snf, setSnf] = useState('');
  const [typed, setTyped] = useState<Record<number, Typed[]>>({}); // the lots of each product obtained (Cream 1, 2, 3 ...)
  const [remarks, setRemarks] = useState('');
  const [stock, setStock] = useState<{ qty: number; uom: string } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const readOnly = loaded?.status === 'confirmed';

  useEffect(() => {
    (async () => {
      try {
        const list = (await api.get<ProcProduct[]>('/mfg/process/products')).data;
        setProducts(list);
        if (chartId != null) {
          const c = (await api.get<Loaded>(`/mfg/process-charts/${chartId}`)).data;
          setLoaded(c); setProductId(Number(c.product_id)); setDate(c.entry_date); setRemarks(c.remarks ?? '');
          setQty(txt(c.input.qty)); setFat(txt(c.input.fat_pct)); setSnf(txt(c.input.snf_pct));
          const by: Record<number, Typed[]> = {};
          for (const l of c.lines) (by[Number(l.product_id)] ??= []).push({ qty: l.qty ? String(l.qty) : '', fat: txt(l.fat_pct), snf: txt(l.snf_pct) });
          setTyped(by);
        } else if (list.length === 1) setProductId(list[0].product_id);
      } catch (err) { setError(getApiErrorMessage(err, 'Could not load the process chart.')); } finally { setLoading(false); }
    })();
  }, [chartId]);

  const product = useMemo(() => products.find((p) => p.product_id === productId) ?? null, [products, productId]);

  // a new chart starts from what is in stock of the product: its fat and SNF % are filled in (they can be changed)
  const pick = (id: number) => {
    setProductId(id); setTyped({}); setResult(null); setQty(''); setFat(''); setSnf(''); setStock(null);
    api.get<{ qty: number; uom: string; fat_pct: number | null; snf_pct: number | null }>('/mfg/process/defaults', { params: { product_id: id } }).then((r) => {
      setStock({ qty: r.data.qty, uom: r.data.uom });
      setFat(r.data.fat_pct == null ? '' : String(r.data.fat_pct)); setSnf(r.data.snf_pct == null ? '' : String(r.data.snf_pct));
    }).catch(() => setStock(null));
  };

  const body = useCallback(() => ({
    product_id: productId, entry_date: date, remarks,
    input: { qty, fat_pct: fat, snf_pct: snf },
    lines: (product?.outputs ?? []).flatMap((o) => (typed[o.product_id] ?? [blankLot()]).map((l) => ({ product_id: o.product_id, qty: l.qty, fat_pct: l.fat, snf_pct: l.snf }))),
  }), [productId, date, remarks, qty, fat, snf, product, typed]);

  useEffect(() => {
    if (readOnly && loaded) return;
    if (!product || !(Number(qty) > 0) || !product.outputs.some((o) => o.role === 'typed' && (typed[o.product_id] ?? []).some((l) => Number(l.qty) > 0))) { setResult(null); return; }
    const t = setTimeout(() => { api.post<Result>('/mfg/process/preview', body()).then((r) => setResult(r.data)).catch(() => setResult(null)); }, 300);
    return () => clearTimeout(t);
  }, [product, qty, fat, snf, typed, body, readOnly, loaded]);

  // a saved, confirmed chart shows the figures it was posted with
  useEffect(() => {
    if (!readOnly || !loaded) return;
    api.post<Result>('/mfg/process/preview', { product_id: loaded.product_id, input: loaded.input, lines: loaded.lines }).then((r) => setResult(r.data)).catch(() => setResult(null));
  }, [readOnly, loaded]);

  const lotsOf = (id: number) => typed[id] ?? [blankLot()];
  const setT = (id: number, i: number, k: keyof Typed, v: string) => setTyped((cur) => ({ ...cur, [id]: (cur[id] ?? [blankLot()]).map((l, j) => (j === i ? { ...l, [k]: v } : l)) }));
  const addLot = (id: number) => setTyped((cur) => ({ ...cur, [id]: [...(cur[id] ?? [blankLot()]), blankLot()] }));
  const dropLot = (id: number, i: number) => setTyped((cur) => ({ ...cur, [id]: (cur[id] ?? []).filter((_, j) => j !== i) }));
  const lineOf = (id: number) => result?.lines.find((l) => Number(l.product_id) === id);
  const balancing = product?.outputs.find((o) => o.role === 'balancing');
  const balLine = balancing ? lineOf(balancing.product_id) : undefined;
  const dis = busy || readOnly;

  const save = async (post: boolean) => {
    setBusy(true); setError('');
    try {
      const id = loaded?.id ?? chartId;
      const r = id ? await api.put<{ id: number }>(`/mfg/process-charts/${id}`, body()) : await api.post<{ id: number }>('/mfg/process-charts', body());
      if (post) await api.post(`/mfg/process-charts/${r.data.id}/confirm`);
      onSaved(); onClose();
    } catch (err) { setError(getApiErrorMessage(err, post ? 'Could not add to stock.' : 'Could not save.')); } finally { setBusy(false); }
  };

  const inputRow = (
    <tr style={{ background: '#fefce8' }}>
      <td className="l">{product?.name ?? '-'} (used)</td>
      <td><input type="number" step="any" min="0" className="cell-input" disabled={dis} value={qty} onChange={(e) => setQty(e.target.value)} /> {product?.unit === 'L' ? 'Lit' : 'KG'}</td>
      <td><input type="number" step="any" className="cell-input" disabled={dis} value={fat} onChange={(e) => setFat(e.target.value)} /></td>
      <td><input type="number" step="any" className="cell-input" disabled={dis} value={snf} onChange={(e) => setSnf(e.target.value)} /></td>
      <td>{result ? n(result.in_sg, 5) : ''}</td><td>{result ? n(result.in_kg, 2) : ''}</td><td>{result?.in_l != null ? n(result.in_l, 2) : ''}</td><td>{result ? n(result.in_kg_fat, 3) : ''}</td><td>{result ? n(result.in_kg_snf, 3) : ''}</td>
    </tr>
  );

  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 9999, padding: '1rem', overflowY: 'auto' }} onClick={onClose}>
      <div style={{ width: '100%', maxWidth: 1080, margin: 'auto', background: '#f8fafc', borderRadius: 10, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)', padding: '1.25rem', maxHeight: '92dvh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>{loaded ? `Process chart ${loaded.no}` : 'New process chart'}{product ? ` · ${product.name}` : ''}</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {loaded && <StatusBadge tone={loaded.status === 'confirmed' ? 'green' : 'amber'}>{loaded.status}</StatusBadge>}
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} aria-label="Close">✕</button>
          </div>
        </div>
        {error && <ErrorBanner message={error} />}
        {loading ? <PageLoader /> : products.length === 0 ? (
          <div className="card" style={{ padding: 16 }}>No product has a process template yet. Open a product in Products and set what it is split into.</div>
        ) : (
          <>
            <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, padding: 16, marginBottom: 12 }}>
              <label>Product<br />
                <select className="cell-input l" style={{ width: 200 }} disabled={dis || !!loaded} value={productId ?? ''} onChange={(e) => pick(Number(e.target.value))}>
                  <option value="">Select...</option>
                  {products.map((p) => <option key={p.product_id} value={p.product_id}>{p.name}</option>)}
                </select>
              </label>
              <label>Date<br /><input type="date" className="cell-input" style={{ width: 140 }} disabled={dis} value={date} onChange={(e) => setDate(e.target.value)} /></label>
              <label style={{ flex: 1, minWidth: 160 }}>Remarks<br /><input className="cell-input l" style={{ width: '100%' }} disabled={dis} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></label>
              {stock && !loaded && <div style={{ alignSelf: 'flex-end', fontSize: '0.85rem', color: 'var(--text-muted)' }}>In stock: <strong>{n(stock.qty, 1)} {stock.uom === 'L' ? 'Lit' : 'KG'}</strong></div>}
            </div>

            {product && (
              <>
                {result && (
                  <div className="card" style={{ padding: 16, marginBottom: 12, display: 'flex', gap: 28, flexWrap: 'wrap', alignItems: 'center' }}>
                    {balancing && balLine && (
                      <div><div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{product.outputs.find((o) => o.product_id === balancing.product_id)?.name} obtained</div>
                        <div style={{ fontSize: '1.9rem', fontWeight: 800, color: 'var(--primary)' }}>{balLine.uom === 'L' ? `${n(balLine.qty_l, 0)} Lit` : `${n(balLine.qty_kg, 1)} KG`}</div></div>
                    )}
                    <div><div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Used / obtained</div><strong>{n(result.in_kg, 1)} KG / {n(result.out_kg, 1)} KG</strong></div>
                    <div><div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Loss (fat / SNF KG)</div><strong>{n(result.loss_kg_fat, 3)} / {n(result.loss_kg_snf, 3)}</strong></div>
                    <StatusBadge tone={result.status === 'OK' ? 'green' : 'amber'}>{result.status === 'OK' ? 'OK' : 'Adjust'}</StatusBadge>
                  </div>
                )}
                {result && result.errors.length > 0 && <ErrorBanner message={result.errors.join(' · ')} />}

                <div className="card" style={{ overflowX: 'auto', marginBottom: 12 }}>
                  <table className="data-grid data-grid--tight">
                    <thead><tr style={{ background: '#f8fafc' }}>
                      {['Product', 'Quantity', 'Fat %', 'SNF %', 'SG', 'Qty (KG)', 'Qty (Lit)', 'Fat (KG)', 'SNF (KG)'].map((h, i) => <th key={h} className={i === 0 ? 'l' : undefined}>{h}</th>)}
                    </tr></thead>
                    <tbody>
                      {inputRow}
                      {product.outputs.map((o) => {
                        const r = lineOf(o.product_id); const bal = o.role === 'balancing';
                        if (bal) {
                          const t = lotsOf(o.product_id)[0];
                          return (
                            <tr key={o.product_id} style={{ background: '#f0f9ff' }}>
                              <td className="l">{o.name} (what is left)</td>
                              <td><em style={{ color: 'var(--text-muted)' }}>calculated</em></td>
                              <td><input type="number" step="any" className="cell-input" disabled={dis} placeholder={r ? n(r.fat_pct, 3) : 'balance'} value={t.fat} onChange={(e) => setT(o.product_id, 0, 'fat', e.target.value)} /></td>
                              <td><input type="number" step="any" className="cell-input" disabled={dis} placeholder={r ? n(r.snf_pct, 3) : 'balance'} value={t.snf} onChange={(e) => setT(o.product_id, 0, 'snf', e.target.value)} /></td>
                              <td>{r ? n(r.sg, 5) : ''}</td><td>{r ? n(r.qty_kg, 2) : ''}</td><td style={{ fontWeight: 700 }}>{r?.qty_l != null ? n(r.qty_l, 2) : ''}</td><td>{r ? n(r.kg_fat, 3) : ''}</td><td>{r ? n(r.kg_snf, 3) : ''}</td>
                            </tr>
                          );
                        }
                        const lots = lotsOf(o.product_id);
                        const sent = (typed[o.product_id] ?? []).filter((l) => Number(l.qty) > 0);
                        return (
                          <Fragment key={o.product_id}>
                            {lots.map((t, i) => {
                              // the result lists only the lots that have a quantity, in order
                              const k = Number(t.qty) > 0 ? sent.indexOf(t) : -1;
                              const lr = k >= 0 ? r?.lots[k] : undefined;
                              return (
                                <tr key={i}>
                                  <td className="l">{o.name}{lots.length > 1 || i > 0 ? ` ${i + 1}` : ''}</td>
                                  <td><input type="number" step="any" min="0" className="cell-input" disabled={dis} value={t.qty} onChange={(e) => setT(o.product_id, i, 'qty', e.target.value)} /> {o.qty_uom === 'kg' ? 'KG' : 'Lit'}</td>
                                  <td><input type="number" step="any" className="cell-input" disabled={dis} value={t.fat} onChange={(e) => setT(o.product_id, i, 'fat', e.target.value)} /></td>
                                  <td>{o.snf_mode === 'formula' ? (lr ? n(lr.snf_pct, 3) : '') : <input type="number" step="any" className="cell-input" disabled={dis} value={t.snf} onChange={(e) => setT(o.product_id, i, 'snf', e.target.value)} />}</td>
                                  <td>{lr ? n(lr.sg, 5) : ''}</td><td>{lr ? n(lr.qty_kg, 2) : ''}</td><td>{lr?.qty_l != null ? n(lr.qty_l, 2) : ''}</td><td>{lr ? n(lr.kg_fat, 3) : ''}</td>
                                  <td>{lr ? n(lr.kg_snf, 3) : ''}{!readOnly && lots.length > 1 && <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: 6 }} onClick={() => dropLot(o.product_id, i)} aria-label="Remove lot">✕</button>}</td>
                                </tr>
                              );
                            })}
                            {(lots.length > 1 || !readOnly) && (
                              <tr style={{ background: '#fafafa' }}>
                                <td className="l">{lots.length > 1 ? `${o.name} total` : ''}</td>
                                <td colSpan={4}>{!readOnly && lots.length < MAX_LOTS && <button type="button" className="btn btn-secondary btn-sm" disabled={dis} onClick={() => addLot(o.product_id)}>+ Add lot</button>}</td>
                                <td>{lots.length > 1 && r ? n(r.qty_kg, 2) : ''}</td><td>{lots.length > 1 && r?.qty_l != null ? n(r.qty_l, 2) : ''}</td><td>{lots.length > 1 && r ? n(r.kg_fat, 3) : ''}</td><td>{lots.length > 1 && r ? n(r.kg_snf, 3) : ''}</td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                      {result && (
                        <>
                          <tr style={{ fontWeight: 700, background: '#f8fafc' }}><td className="l">Obtained</td><td colSpan={4} /><td>{n(result.out_kg, 2)}</td><td /><td>{n(result.out_kg_fat, 3)}</td><td>{n(result.out_kg_snf, 3)}</td></tr>
                          <tr style={{ fontWeight: 700 }}><td className="l">Loss (used - obtained)</td><td colSpan={4} /><td>{n(result.loss_kg, 2)}</td><td /><td style={{ color: result.loss_kg_fat < 0 ? '#b91c1c' : '#15803d' }}>{n(result.loss_kg_fat, 3)}</td><td style={{ color: result.loss_kg_snf < 0 ? '#b91c1c' : '#15803d' }}>{n(result.loss_kg_snf, 3)}</td></tr>
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: 10 }}>
                  Leave the fat and SNF of the "what is left" product empty to take what is left of the quantity used. Type them when measured: the difference is then the loss, and the chart says Adjust if it is over the tolerance in Unit Setup.
                </div>
              </>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {!readOnly && <button className="btn btn-secondary" disabled={busy || !result || result.errors.length > 0} onClick={() => void save(false)}>Save draft</button>}
              {!readOnly && <button className="btn btn-primary" disabled={busy || !result || result.errors.length > 0} onClick={() => void save(true)}>Save and add to stock</button>}
              <button className="btn btn-secondary" onClick={() => window.print()}>Print</button>
              <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
