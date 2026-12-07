import { DeliteBack } from '../../components/DeliteBack';
import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, getLocalTodayIso } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface Row { product_id: number; name: string; unit: string; qty_nos: number; qty_kg: number; qty_l: number; kg_fat: number; kg_snf: number; fat_pct: number; snf_pct: number }
interface Led { id: number; entry_date: string; qty_kg: number; kg_fat: number; kg_snf: number; qty_l: number; qty_nos: number; movement_type: string; note: string | null }
const cell = { padding: '8px 10px', borderBottom: '1px solid var(--border)', textAlign: 'right' as const, whiteSpace: 'nowrap' as const };
const left = { ...cell, textAlign: 'left' as const };
const n = (v: number, dp = 0) => Number(v).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp });
const inp = { height: 34, padding: '0 8px', border: '1px solid var(--border)', borderRadius: 6 };

/** Step 2: stock with quantity, total fat and total SNF for every product, with a ledger per product. */
export default function MfgStock() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Row | null>(null);
  const [ledger, setLedger] = useState<Led[]>([]);
  const [form, setForm] = useState({ product_id: '', movement_type: 'OPENING', direction: 'in', entry_date: getLocalTodayIso(), qty: '', uom: 'L', fat_pct: '', snf_pct: '', note: '' });
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setRows((await api.get<Row[]>('/mfg/stock')).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the stock.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const show = async (r: Row) => {
    setOpen(r);
    try { setLedger((await api.get<Led[]>(`/mfg/stock/${r.product_id}/ledger`)).data); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the ledger.')); }
  };
  const add = async () => {
    setBusy(true);
    try {
      await api.post('/mfg/stock/entries', { ...form, product_id: Number(form.product_id) });
      setForm({ ...form, qty: '', note: '' }); setError(''); await load(); if (open) await show(open);
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save the entry.')); } finally { setBusy(false); }
  };
  return (
    <Page><DeliteBack />
      <PageHeader title="Stock" subtitle="Quantity, total fat and total SNF of every product. Fat % and SNF % are calculated." />
      {error && <ErrorBanner message={error} />}
      {loading ? <LoadingSpinner /> : (
        <div className="card" style={{ overflowX: 'auto', marginBottom: 16 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
            <thead><tr style={{ background: '#f8fafc' }}>{['Product', 'KG', 'Lit', 'Nos', 'Fat KG', 'SNF KG', 'Fat %', 'SNF %'].map((h, i) => <th key={h} style={{ ...(i ? cell : left), fontWeight: 700 }}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.product_id} onClick={() => void show(r)} style={{ cursor: 'pointer', background: open?.product_id === r.product_id ? '#eef2ff' : undefined }}>
                  <td style={left}>{r.name}</td><td style={cell}>{n(r.qty_kg)}</td><td style={cell}>{n(r.qty_l)}</td><td style={cell}>{n(r.qty_nos)}</td><td style={cell}>{n(r.kg_fat, 1)}</td><td style={cell}>{n(r.kg_snf, 1)}</td>
                  <td style={cell}>{n(r.fat_pct, 2)}</td><td style={cell}>{n(r.snf_pct, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="card" style={{ padding: 12, marginBottom: 16 }}>
        <strong>Add stock entry</strong>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
          <select style={inp} value={form.product_id} onChange={(e) => setForm({ ...form, product_id: e.target.value })}>
            <option value="">Product</option>{rows.map((r) => <option key={r.product_id} value={r.product_id}>{r.name}</option>)}
          </select>
          <select style={inp} value={form.movement_type} onChange={(e) => setForm({ ...form, movement_type: e.target.value })}>
            <option value="OPENING">Opening</option><option value="RECEIPT">Receipt</option><option value="PHYSICAL_ADJUSTMENT">Adjustment</option>
          </select>
          <select style={inp} value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value })}><option value="in">In</option><option value="out">Out</option></select>
          <input style={inp} type="date" value={form.entry_date} onChange={(e) => setForm({ ...form, entry_date: e.target.value })} />
          <input style={{ ...inp, width: 100 }} inputMode="decimal" placeholder="Qty" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} />
          <select style={inp} value={form.uom} onChange={(e) => setForm({ ...form, uom: e.target.value })}><option value="L">Lit</option><option value="kg">KG</option></select>
          <input style={{ ...inp, width: 80 }} inputMode="decimal" placeholder="Fat %" value={form.fat_pct} onChange={(e) => setForm({ ...form, fat_pct: e.target.value })} />
          <input style={{ ...inp, width: 80 }} inputMode="decimal" placeholder="SNF %" value={form.snf_pct} onChange={(e) => setForm({ ...form, snf_pct: e.target.value })} />
          <input style={{ ...inp, width: 180 }} placeholder="Note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          <button className="btn btn-primary" disabled={busy || !form.product_id || !form.qty} onClick={() => void add()}>Save</button>
        </div>
      </div>
      {open && (
        <div className="card" style={{ overflowX: 'auto' }}>
          <div style={{ padding: 10, fontWeight: 700 }}>{open.name} ledger</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead><tr style={{ background: '#f8fafc' }}>{['Date', 'Movement', 'KG', 'Lit', 'Nos', 'Fat KG', 'SNF KG', 'Note'].map((h, i) => <th key={h} style={{ ...(i === 0 || i === 1 || i === 7 ? left : cell), fontWeight: 700 }}>{h}</th>)}</tr></thead>
            <tbody>
              {ledger.length === 0 && <tr><td style={left} colSpan={8}>No movements yet.</td></tr>}
              {ledger.map((l) => (
                <tr key={l.id}><td style={left}>{formatDateDDMMYYYY(l.entry_date)}</td><td style={left}>{l.movement_type.replace(/_/g, ' ').toLowerCase()}</td><td style={cell}>{n(l.qty_kg, 1)}</td><td style={cell}>{n(l.qty_l, 1)}</td><td style={cell}>{n(l.qty_nos)}</td><td style={cell}>{n(l.kg_fat, 2)}</td><td style={cell}>{n(l.kg_snf, 2)}</td><td style={left}>{l.note ?? ''}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
