import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { ddmmyyyy, getLocalTodayIso, formatNumber as n } from '../lib/format';
import { ConfirmDialog, ErrorBanner } from './UiPrimitives';
import { DataTable } from './DataTable';
import { Field, FormBar } from './FormKit';

export interface LedgerEntry { id: number; date: string; type: string; qty_kg: number; qty_l: number | null; qty_nos: number; note: string; cancelled: boolean }
interface EntryType { code: string; label: string; group: 'despatch' | 'other' | 'return' }
const GROUPS = [['other', 'Sale and other disposal'], ['despatch', 'Despatch to other dairies'], ['return', 'Returns']] as const;
const OWN = [['RECEIPT', 'Receipt / production'], ['OPENING', 'Opening stock'], ['PHYSICAL_ADJUSTMENT', 'Gain / loss on count']];

/** Entries typed for one product: the form, and the period's entries with a cancel on each. */
export function LedgerEntries({ product, entries, onChanged }: { product: { id: number; unit: string; kind: string | null }; entries: LedgerEntry[]; onChanged: () => void }) {
  const today = getLocalTodayIso();
  const unit = product.unit.toLowerCase();
  const milk = unit !== 'nos' && product.kind !== 'consumable';
  const blank = { entry_date: today, movement_type: product.kind === 'consumable' ? 'USED_ITEM' : 'SALE_OTHER', direction: 'in', qty: '', fat_pct: '', snf_pct: '', party: '', remarks: '' };
  const [form, setForm] = useState(blank);
  const [types, setTypes] = useState<EntryType[]>([]);
  const [parties, setParties] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancel, setCancel] = useState<LedgerEntry | null>(null);
  useEffect(() => {
    api.get<EntryType[]>('/mfg/stock-entry-types').then((r) => setTypes(r.data)).catch((err) => setError(getApiErrorMessage(err, 'Could not load the entry types.')));
    api.get<Array<{ name: string; is_active: boolean }>>('/production/parties').then((r) => setParties(r.data.filter((p) => p.is_active).map((p) => p.name))).catch(() => undefined);
  }, []);

  const send = async (request: () => Promise<unknown>) => {
    setError(''); setBusy(true);
    try { await request(); onChanged(); return true; } catch (err) { setError(getApiErrorMessage(err, 'Could not save the entry.')); return false; } finally { setBusy(false); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await send(() => api.post('/mfg/product-register/entries', { ...form, product_id: product.id }))) setForm({ ...blank, entry_date: form.entry_date, movement_type: form.movement_type });
  };
  const input = (k: keyof typeof blank, extra: Record<string, unknown> = {}) => <input className="field-input" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...extra} />;
  const label = (code: string) => OWN.find(([c]) => c === code)?.[1] ?? types.find((t) => t.code === code)?.label ?? code;
  const qty = (e: LedgerEntry) => Number((unit === 'l' ? e.qty_l : unit === 'nos' ? e.qty_nos : e.qty_kg) ?? 0);

  return (
    <>
      <h3>Add entry</h3>
      {error && <ErrorBanner message={error} />}
      <FormBar onSubmit={save}>
        <Field label="Date">{input('entry_date', { type: 'date', max: today, required: true })}</Field>
        <Field label="Type of entry">
          <select className="field-input" value={form.movement_type} onChange={(e) => setForm({ ...form, movement_type: e.target.value })}>
            {GROUPS.map(([g, name]) => <optgroup key={g} label={name}>{types.filter((t) => t.group === g).map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</optgroup>)}
            <optgroup label="Stock">{OWN.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</optgroup>
          </select>
        </Field>
        {form.movement_type === 'PHYSICAL_ADJUSTMENT' && (
          <Field label="Gain or loss" size="sm">
            <select className="field-input" value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value })}><option value="in">Gain</option><option value="out">Loss</option></select>
          </Field>
        )}
        <Field label={`Quantity (${product.unit})`} size="sm">{input('qty', { inputMode: 'decimal', required: true })}</Field>
        {milk && <Field label="Fat %" size="sm">{input('fat_pct', { inputMode: 'decimal' })}</Field>}
        {milk && <Field label="SNF %" size="sm">{input('snf_pct', { inputMode: 'decimal' })}</Field>}
        <Field label="Sold to / received from">{input('party', { list: 'ledger-parties' })}</Field>
        <Field label="Remarks" size="grow">{input('remarks')}</Field>
        <button type="submit" className="btn btn-primary" disabled={busy}>Save entry</button>
      </FormBar>
      <datalist id="ledger-parties">{parties.map((p) => <option key={p} value={p} />)}</datalist>
      {entries.length > 0 && (
        <DataTable rows={entries} getRowKey={(e) => String(e.id)} searchable={false} paginate={false} dense
          columns={[
            { key: 'date', header: 'Date', render: (e: LedgerEntry) => ddmmyyyy(e.date) },
            { key: 'type', header: 'Type of entry', render: (e: LedgerEntry) => label(e.type) },
            { key: 'qty', header: `Quantity (${product.unit})`, align: 'right', render: (e: LedgerEntry) => n(Math.abs(qty(e)), 2) },
            { key: 'note', header: 'Party / remarks', render: (e: LedgerEntry) => e.note },
            { key: 'action', header: 'Action', render: (e: LedgerEntry) => (e.cancelled ? 'Cancelled' : <button type="button" className="btn-secondary" disabled={busy} onClick={() => setCancel(e)}>Cancel</button>) },
          ]} />
      )}
      <ConfirmDialog open={!!cancel} title="Cancel entry" message="Cancel this entry? It stays in the history but no longer counts in the stock." confirmLabel="Cancel entry" cancelLabel="Keep" danger
        onCancel={() => setCancel(null)} onConfirm={() => { const id = cancel!.id; setCancel(null); void send(() => api.post(`/mfg/product-register/entries/${id}/cancel`)); }} />
    </>
  );
}
