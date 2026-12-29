import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../../lib/api';
import { ddmmyyyy, formatNumber as n } from '../../../lib/format';
import { ConfirmDialog, ErrorBanner, StatusBadge } from '../../../components/UiPrimitives';
import { PageLoader } from '../../../components/LoadingSpinner';
import { OtherUnionClosing } from '../../../components/OtherUnionStock';
import { active, unitName, type DayProduct } from './types';

interface Line { product_id: number; name: string; unit: string; system_qty: number; physical_qty: number | null; reason: string }
interface Close { date: string; status: string; remarks: string; lines: Line[] }
type Counts = Record<number, { q: string; reason: string }>;

/** Closing the day: type what was counted beside each product. A reason is asked only where the count differs. */
export function StockClose({ date, products, onSaved }: { date: string; products: DayProduct[]; onSaved: () => Promise<void> }) {
  const [d, setD] = useState<Close | null>(null);
  const [counts, setCounts] = useState<Counts>({});
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const apply = (c: Close) => {
    setD(c);
    setCounts(Object.fromEntries(c.lines.map((l) => [l.product_id, { q: l.physical_qty == null ? '' : String(l.physical_qty), reason: l.reason ?? '' }])));
  };
  const load = useCallback(async () => {
    try { apply((await api.get<Close>(`/mfg/day-close/${date}`)).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the day.')); }
  }, [date]);
  useEffect(() => { setD(null); void load(); }, [load]);
  if (!d || d.date !== date) return error ? <ErrorBanner message={error} /> : <PageLoader />;
  const closed = d.status === 'confirmed';
  const moved = new Map(products.map((p) => [p.id, p]));
  // water has no stock, so there is nothing to count unless the person asks for every product
  const shown = d.lines.filter((l) => { const p = moved.get(l.product_id); return all || (counts[l.product_id]?.q ?? '') !== '' || (!!p && p.code !== 'WATER' && active(p)); });
  const diffOf = (l: Line) => { const q = counts[l.product_id]?.q ?? ''; return q === '' ? null : Math.round((Number(q) - l.system_qty) * 1000) / 1000; };
  const counted = d.lines.filter((l) => (counts[l.product_id]?.q ?? '') !== '').length;
  const differ = d.lines.filter((l) => Math.abs(diffOf(l) ?? 0) > 0.0005).length;
  const set = (id: number, patch: Partial<Counts[number]>) => setCounts((c) => ({ ...c, [id]: { ...(c[id] ?? { q: '', reason: '' }), ...patch } }));
  const fill = () => setCounts((c) => ({ ...c, ...Object.fromEntries(shown.filter((l) => (c[l.product_id]?.q ?? '') === '' && l.system_qty >= 0).map((l) => [l.product_id, { q: String(l.system_qty), reason: '' }])) }));
  const save = async () => {
    setBusy(true);
    try {
      apply((await api.put<Close>(`/mfg/day-close/${date}`, { remarks: d.remarks, lines: d.lines.map((l) => ({ product_id: l.product_id, physical_qty: counts[l.product_id]?.q ?? '', reason: counts[l.product_id]?.reason })) })).data);
      setError(''); return true;
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save.')); return false; } finally { setBusy(false); }
  };
  const close = async () => {
    setAsking(false);
    if (!(await save())) return;
    setBusy(true);
    try { await api.post(`/mfg/day-close/${date}/confirm`); await load(); await onSaved(); } catch (err) { setError(getApiErrorMessage(err, 'Could not close the day.')); } finally { setBusy(false); }
  };
  return (
    <>
      {error && <ErrorBanner message={error} />}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
        <StatusBadge tone={closed ? 'green' : 'amber'}>{closed ? 'closed' : d.status === 'open' ? 'draft saved' : 'not closed'}</StatusBadge>
        <span>{counted} counted{differ ? `, ${differ} differ` : ''}</span>
        <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show all products</label>
        {!closed && <button className="btn btn-secondary" disabled={busy} onClick={fill}>Fill with system figures</button>}
      </div>
      <div className="card" style={{ overflowX: 'auto', marginBottom: 12, maxWidth: 820 }}>
        <table className="data-grid data-grid--tight">
          <thead><tr><th className="l">Product</th><th>In system</th><th>Counted</th><th className="l">Difference</th></tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td className="l" colSpan={4}>No stock or movement on this date. Tick Show all products to count any product.</td></tr>}
            {shown.map((l) => {
              const c = counts[l.product_id] ?? { q: '', reason: '' }; const diff = diffOf(l); const bad = diff != null && Math.abs(diff) > 0.0005;
              return (
                <tr key={l.product_id}>
                  <td className="l" style={{ whiteSpace: 'normal' }}>{l.name} ({unitName(l.unit)})</td>
                  <td><strong>{n(l.system_qty, 2)}</strong></td>
                  <td>{closed ? n(l.physical_qty, 2) : <input className="cell-input" style={{ width: 92, textAlign: 'right' }} inputMode="decimal" aria-label={`Counted ${l.name}`} value={c.q} onChange={(e) => set(l.product_id, { q: e.target.value })} />}</td>
                  <td className="l">
                    {!bad ? (diff == null ? '' : 'matches') : (
                      <>
                        <strong style={{ color: '#b91c1c', marginRight: 8 }}>{diff > 0 ? '+' : ''}{n(diff, 2)}</strong>
                        {closed ? c.reason : <input className="cell-input" style={{ width: 220 }} placeholder="Why does it differ?" aria-label={`Reason ${l.name}`} value={c.reason} onChange={(e) => set(l.product_id, { reason: e.target.value })} />}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!closed && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" disabled={busy || !counted} onClick={() => void save()}>Save draft</button>
          <button className="btn btn-primary" disabled={busy || !counted} onClick={() => setAsking(true)}>Close the day</button>
        </div>
      )}
      <ConfirmDialog open={asking} title="Close the day" message={`Close ${ddmmyyyy(date)}? ${differ ? `${differ} difference(s) will be posted as adjustments. ` : ''}Nothing more can be entered on or before this date.`} confirmLabel="Close the day" onConfirm={() => void close()} onCancel={() => setAsking(false)} />
      <OtherUnionClosing date={date} />
    </>
  );
}
