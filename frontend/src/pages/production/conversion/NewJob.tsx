import { useState, type FormEvent } from 'react';
import { getLocalTodayIso } from '../../../lib/format';
import { Field } from '../../../components/FormKit';
import type { Options } from './types';

const OTHER = 'other';

/** A new conversion of material we received. What we send out comes from the tanker dispatches. */
export function NewJob({ options, busy, onSave }: { options: Options; busy: boolean; onSave: (body: Record<string, unknown>) => Promise<boolean> }) {
  const blank = { entry_date: getLocalTodayIso(), party: '', party_name: '', material: '', unit: 'L', qty: '', fat_pct: '', snf_pct: '', make_product: '', remarks: '' };
  const [form, setForm] = useState(blank);
  const set = (k: keyof typeof blank, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const input = (k: keyof typeof blank, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => <input className="field-input" value={form[k]} onChange={(e) => set(k, e.target.value)} {...more} />;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const [type, value] = form.party.split(':');
    const who = type === 'unit' ? { party_unit_id: Number(value) } : { party_name: form.party === OTHER ? form.party_name : value };
    if (await onSave({ ...form, ...who })) setForm({ ...blank, party: form.party, party_name: form.party_name });
  };
  return (
    <form onSubmit={(e) => void save(e)} className="card" style={{ padding: 16, marginBottom: 16 }}>
      <strong>Material received for conversion</strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, alignItems: 'end', marginTop: 10 }}>
        <Field label="Date">{input('entry_date', { type: 'date', max: getLocalTodayIso(), required: true })}</Field>
        <Field label="Received from">
          <select className="field-input" value={form.party} required onChange={(e) => set('party', e.target.value)}>
            <option value="">Choose</option>
            <optgroup label="Dairies">{options.units.map((u) => <option key={u.id} value={`unit:${u.id}`}>{u.name}</option>)}</optgroup>
            {options.bmcs.length > 0 && <optgroup label="Our BMCs">{options.bmcs.map((b) => <option key={b} value={`bmc:${b}`}>{b}</option>)}</optgroup>}
            <option value={OTHER}>Other (type the name)</option>
          </select>
        </Field>
        {form.party === OTHER && <Field label="Name">{input('party_name', { required: true })}</Field>}
        <Field label="Material">{input('material', { list: 'job-products', required: true })}</Field>
        <Field label="Quantity">{input('qty', { inputMode: 'decimal', required: true })}</Field>
        <Field label="Unit"><select className="field-input" value={form.unit} onChange={(e) => set('unit', e.target.value)}><option value="L">Lit</option><option value="kg">KG</option><option value="Nos">Nos</option></select></Field>
        <Field label="Fat %">{input('fat_pct', { inputMode: 'decimal' })}</Field>
        <Field label="SNF %">{input('snf_pct', { inputMode: 'decimal' })}</Field>
        <Field label="To be made">{input('make_product', { list: 'job-products', required: true })}</Field>
        <Field label="Remarks (optional)">{input('remarks')}</Field>
        <button type="submit" className="btn btn-primary" disabled={busy}>Save</button>
      </div>
      <datalist id="job-products">{options.products.map((p) => <option key={p.id} value={p.name} />)}</datalist>
    </form>
  );
}
