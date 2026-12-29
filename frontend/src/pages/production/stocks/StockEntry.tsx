import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../../lib/api';
import { ErrorBanner } from '../../../components/UiPrimitives';
import OtherUnionStock from '../../../components/OtherUnionStock';
import { Field } from '../../../components/FormKit';
import { stockInputMode, UOM_LABEL, type StockUom } from '../../../lib/stockUnits';
import type { DayProduct } from './types';

interface EntryType { code: string; label: string; direction: 'in' | 'out'; group: 'despatch' | 'other' | 'return' }
const GROUPS = [['despatch', 'Despatch to other dairies'], ['other', 'Other disposal'], ['return', 'Returns']] as const;

/** One form for every typed entry: opening, receipt, despatch, return or adjustment. The date is the page's date. */
export function StockEntry({ date, products, onSaved }: { date: string; products: DayProduct[]; onSaved: () => Promise<void> }) {
  const [types, setTypes] = useState<EntryType[]>([]);
  const [whose, setWhose] = useState<'own' | 'other'>('own');
  const [form, setForm] = useState({ product_id: '', movement_type: 'OPENING', direction: 'in', qty: '', uom: 'L', fat_pct: '', snf_pct: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  useEffect(() => { api.get<EntryType[]>('/mfg/stock-entry-types').then((r) => setTypes(r.data)).catch((err) => setError(getApiErrorMessage(err, 'Could not load the entry types.'))); }, []);
  const fixed = types.find((t) => t.code === form.movement_type);
  const product = products.find((p) => String(p.id) === form.product_id);
  const mode = stockInputMode(product);
  const uom: StockUom = mode.uoms.includes(form.uom as StockUom) ? (form.uom as StockUom) : mode.defaultUom;
  const add = async () => {
    setBusy(true); setSaved('');
    try {
      await api.post('/mfg/stock/entries', { ...form, uom, product_id: Number(form.product_id), entry_date: date });
      setSaved(`Saved: ${product?.name} ${form.qty} ${UOM_LABEL[uom]}.`);
      setForm({ ...form, qty: '', fat_pct: '', snf_pct: '', note: '' }); setError(''); await onSaved();
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save the entry.')); } finally { setBusy(false); }
  };
  const owner = (
    <Field label="Whose stock">
      <select className="field-input" value={whose} onChange={(e) => setWhose(e.target.value as 'own' | 'other')}>
        <option value="own">Our stock</option><option value="other">Another union (kept here)</option>
      </select>
    </Field>
  );
  if (whose === 'other') return <OtherUnionStock owner={owner} />;
  const text = (k: 'qty' | 'fat_pct' | 'snf_pct' | 'note', label: string) => (
    <Field label={label}><input className="field-input" inputMode={k === 'note' ? undefined : 'decimal'} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></Field>
  );
  return (
    <div className="card" style={{ padding: 16, maxWidth: 760 }}>
      {error && <ErrorBanner message={error} />}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, alignItems: 'end' }}>
        {owner}
        <Field label="Entry">
          <select className="field-input" value={form.movement_type} onChange={(e) => setForm({ ...form, movement_type: e.target.value })}>
            <option value="OPENING">Opening</option><option value="RECEIPT">Receipt</option><option value="PHYSICAL_ADJUSTMENT">Adjustment</option>
            {GROUPS.map(([g, label]) => <optgroup key={g} label={label}>{types.filter((t) => t.group === g).map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</optgroup>)}
          </select>
        </Field>
        {form.movement_type === 'PHYSICAL_ADJUSTMENT' && !fixed && (
          <Field label="Add or reduce"><select className="field-input" value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value })}><option value="in">Add</option><option value="out">Reduce</option></select></Field>
        )}
        <Field label="Product">
          <select className="field-input" value={form.product_id} onChange={(e) => { const m = stockInputMode(products.find((x) => String(x.id) === e.target.value)); setForm({ ...form, product_id: e.target.value, uom: m.defaultUom, fat_pct: '', snf_pct: '' }); }}>
            <option value="">Choose</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        {text('qty', `Quantity (${UOM_LABEL[uom]})`)}
        {mode.uoms.length > 1 && (
          <Field label="Unit"><select className="field-input" value={uom} onChange={(e) => setForm({ ...form, uom: e.target.value })}>{mode.uoms.map((u) => <option key={u} value={u}>{UOM_LABEL[u]}</option>)}</select></Field>
        )}
        {mode.fatSnf && text('fat_pct', 'Fat %')}
        {mode.fatSnf && text('snf_pct', 'SNF %')}
        {text('note', 'Note (optional)')}
        <button className="btn btn-primary" disabled={busy || !form.product_id || !form.qty} onClick={() => void add()}>Save</button>
      </div>
      {saved && <p role="status" style={{ margin: '10px 0 0', color: '#15803d' }}>{saved}</p>}
    </div>
  );
}
