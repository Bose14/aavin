import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, getLocalTodayIso, formatNumber as n } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import OtherUnionStock from '../../components/OtherUnionStock';
import { Field } from '../../components/FormKit';
import { stockInputMode, UOM_LABEL } from '../../lib/stockUnits';
import type { StockUom } from '../../lib/stockUnits';

interface Row { product_id: number; name: string; unit: string; kind: string | null; qty_nos: number; qty_kg: number; qty_l: number; kg_fat: number; kg_snf: number; fat_pct: number; snf_pct: number }
interface Led { id: number; entry_date: string; qty_kg: number; kg_fat: number; kg_snf: number; qty_l: number; qty_nos: number; movement_type: string; note: string | null }

interface EntryType { code: string; label: string; direction: 'in' | 'out'; group: 'despatch' | 'other' | 'return' }
const GROUPS = [['despatch', 'Despatch to other dairies'], ['other', 'Other disposal'], ['return', 'Returns']] as const;

/** Step 2: stock with quantity, total fat and total SNF for every product, with a ledger per product. */
export default function MfgStock() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Row | null>(null);
  const [ledger, setLedger] = useState<Led[]>([]);
  const [form, setForm] = useState({ product_id: '', movement_type: 'OPENING', direction: 'in', entry_date: getLocalTodayIso(), qty: '', uom: 'L', fat_pct: '', snf_pct: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [types, setTypes] = useState<EntryType[]>([]);
  // whose stock the entry is for: our own, or another union's that is kept here
  const [whose, setWhose] = useState<'own' | 'other'>('own');
  useEffect(() => { api.get<EntryType[]>('/mfg/stock-entry-types').then((r) => setTypes(r.data)).catch((err) => setError(getApiErrorMessage(err, 'Could not load the entry types.'))); }, []);
  const fixed = types.find((t) => t.code === form.movement_type);
  const load = useCallback(async () => {
    try { setRows((await api.get<Row[]>('/mfg/stock')).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the stock.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const show = async (r: Row) => {
    setOpen(r);
    try { setLedger((await api.get<Led[]>(`/mfg/stock/${r.product_id}/ledger`)).data); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the ledger.')); }
  };
  const mode = stockInputMode(rows.find((r) => String(r.product_id) === form.product_id));
  const uom: StockUom = mode.uoms.includes(form.uom as StockUom) ? (form.uom as StockUom) : mode.defaultUom;
  const add = async () => {
    setBusy(true);
    try {
      await api.post('/mfg/stock/entries', { ...form, uom, product_id: Number(form.product_id) });
      setForm({ ...form, qty: '', note: '' }); setError(''); await load(); if (open) await show(open);
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save the entry.')); } finally { setBusy(false); }
  };
  const owner = (
    <Field label="Whose stock">
      <select className="field-input" value={whose} onChange={(e) => setWhose(e.target.value as 'own' | 'other')}>
        <option value="own">Our stock</option><option value="other">Another union (kept here)</option>
      </select>
    </Field>
  );
  return (
    <Page>
      <PageHeader title="Stock" subtitle="Quantity, total fat and total SNF of every product. Fat % and SNF % are calculated. Whole Milk is the milk acknowledged from the tankers (as the BMCs sent it) less the milk sent to other dairies; it needs no opening and updates as tankers are acknowledged. What production uses of it is deducted by the charts and batches." />
      {error && <ErrorBanner message={error} />}
      {loading ? <PageLoader /> : whose === 'own' && (
        <div className="card" style={{ overflowX: 'auto', marginBottom: 16 }}>
          <table className="data-grid">
            <thead><tr style={{ background: '#f8fafc' }}>{['Product', 'KG', 'Lit', 'Nos', 'Fat KG', 'SNF KG', 'Fat %', 'SNF %'].map((h, i) => <th key={h} className={i ? undefined : 'l'}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.product_id} onClick={() => void show(r)} style={{ cursor: 'pointer', background: open?.product_id === r.product_id ? '#eef2ff' : undefined }}>
                  <td className="l">{r.name}</td><td>{n(r.qty_kg)}</td><td>{n(r.qty_l)}</td><td>{n(r.qty_nos)}</td><td>{n(r.kg_fat, 1)}</td><td>{n(r.kg_snf, 1)}</td>
                  <td>{n(r.fat_pct, 2)}</td><td>{n(r.snf_pct, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {whose === 'other' ? <OtherUnionStock owner={owner} /> : (
      <div className="card" style={{ padding: 12, marginBottom: 16 }}>
        <strong>Add stock entry</strong>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
          <select className="cell-input" aria-label="Whose stock" value={whose} onChange={(e) => setWhose(e.target.value as 'own' | 'other')}><option value="own">Our stock</option><option value="other">Another union (kept here)</option></select>
          <select className="cell-input" value={form.product_id} onChange={(e) => { const m = stockInputMode(rows.find((x) => String(x.product_id) === e.target.value)); setForm({ ...form, product_id: e.target.value, uom: m.defaultUom, fat_pct: '', snf_pct: '' }); }}>
            <option value="">Product</option>{rows.map((r) => <option key={r.product_id} value={r.product_id}>{r.name}</option>)}
          </select>
          <select className="cell-input" value={form.movement_type} onChange={(e) => setForm({ ...form, movement_type: e.target.value })}>
            <option value="OPENING">Opening</option><option value="RECEIPT">Receipt</option><option value="PHYSICAL_ADJUSTMENT">Adjustment</option>
            {GROUPS.map(([g, label]) => <optgroup key={g} label={label}>{types.filter((t) => t.group === g).map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</optgroup>)}
          </select>
          <select className="cell-input" value={fixed?.direction ?? form.direction} disabled={!!fixed} onChange={(e) => setForm({ ...form, direction: e.target.value })}><option value="in">In</option><option value="out">Out</option></select>
          <input className="cell-input" type="date" value={form.entry_date} onChange={(e) => setForm({ ...form, entry_date: e.target.value })} />
          <input className="cell-input" style={{ width: 100 }} inputMode="decimal" placeholder={`Qty (${UOM_LABEL[uom]})`} value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} />
          {mode.uoms.length === 1
            ? <select className="cell-input" value={mode.uoms[0]} disabled><option value={mode.uoms[0]}>{UOM_LABEL[mode.uoms[0]]}</option></select>
            : <select className="cell-input" value={uom} onChange={(e) => setForm({ ...form, uom: e.target.value })}>{mode.uoms.map((u: StockUom) => <option key={u} value={u}>{UOM_LABEL[u]}</option>)}</select>}
          {mode.fatSnf && (
            <>
              <input className="cell-input" style={{ width: 80 }} inputMode="decimal" placeholder="Fat %" value={form.fat_pct} onChange={(e) => setForm({ ...form, fat_pct: e.target.value })} />
              <input className="cell-input" style={{ width: 80 }} inputMode="decimal" placeholder="SNF %" value={form.snf_pct} onChange={(e) => setForm({ ...form, snf_pct: e.target.value })} />
            </>
          )}
          <input className="cell-input" style={{ width: 180 }} placeholder="Note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          <button className="btn btn-primary" disabled={busy || !form.product_id || !form.qty} onClick={() => void add()}>Save</button>
        </div>
      </div>
      )}
      {whose === 'own' && open && (
        <div className="card" style={{ overflowX: 'auto' }}>
          <div style={{ padding: 10, fontWeight: 700 }}>{open.name} ledger</div>
          <table className="data-grid">
            <thead><tr style={{ background: '#f8fafc' }}>{['Date', 'Movement', 'KG', 'Lit', 'Nos', 'Fat KG', 'SNF KG', 'Note'].map((h, i) => <th key={h} className={i === 0 || i === 1 || i === 7 ? 'l' : undefined}>{h}</th>)}</tr></thead>
            <tbody>
              {ledger.length === 0 && <tr><td className="l" colSpan={8}>No movements yet.</td></tr>}
              {ledger.map((l) => (
                <tr key={l.id}><td className="l">{formatDateDDMMYYYY(l.entry_date)}</td><td className="l">{l.movement_type.replace(/_/g, ' ').toLowerCase()}</td><td>{n(l.qty_kg, 1)}</td><td>{n(l.qty_l, 1)}</td><td>{n(l.qty_nos)}</td><td>{n(l.kg_fat, 2)}</td><td>{n(l.kg_snf, 2)}</td><td className="l">{l.note ?? ''}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
