import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { ddmmyyyy, getLocalTodayIso, formatNumber as n } from '../lib/format';
import { ConfirmDialog, ErrorBanner } from './UiPrimitives';
import { DataTable } from './DataTable';
import type { DataColumn } from './DataTable';
import { Field, FormBar } from './FormKit';

interface PartyEntry { id: number; entry_date: string; party: string; product_id: number; entry_type: string; qty: number; fat_pct: number; snf_pct: number; remarks: string | null; cancelled: boolean }
interface Balance { party: string; product: string; unit: string; opening: number; received: number; disposed: number; closing: number; closing_fat_kg: number; closing_snf_kg: number }
interface Data { entries: PartyEntry[]; parties: string[]; balances: Balance[]; products: Array<{ id: number; name: string; unit: string }> }

const amount = (key: keyof Balance, header: string): DataColumn<Balance> => ({ key, header, align: 'right', render: (r) => n(Number(r[key]), 2) });
const BALANCE_COLUMNS: DataColumn<Balance>[] = [
  { key: 'party', header: 'Union', render: (r) => r.party },
  { key: 'product', header: 'Product', render: (r) => `${r.product} (${r.unit})` },
  amount('opening', 'Opening'), amount('received', 'Received'), amount('disposed', 'Disposed'), amount('closing', 'Closing'),
  amount('closing_fat_kg', 'Fat KG'), amount('closing_snf_kg', 'SNF KG'),
];

/** The account of each union's stock held here, as on one date. */
export function OtherUnionBalances({ rows }: { rows: Balance[] }) {
  return <DataTable rows={rows} columns={BALANCE_COLUMNS} getRowKey={(r) => `${r.party}-${r.product}`} dense searchable={false} paginate={false} emptyMessage="No stock of another union." />;
}

/** Day Close: other unions' closing stock on the date being closed. Nothing shows for a dairy that holds none. */
export function OtherUnionClosing({ date }: { date: string }) {
  const [rows, setRows] = useState<Balance[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setRows([]); setError('');
    api.get<Data>('/mfg/party-stock', { params: { date } })
      .then((r) => { if (live) setRows(r.data.balances); })
      .catch((err) => { if (live) setError(getApiErrorMessage(err, 'Could not load the other unions\' stock.')); });
    return () => { live = false; };
  }, [date]);
  if (error) return <ErrorBanner message={error} />;
  if (!rows.length) return null;
  return (
    <>
      <h3>Stock held for other unions</h3>
      <OtherUnionBalances rows={rows} />
    </>
  );
}

/** Stock entry for another union: what was received from it or given out for it. It never changes your own stock. */
export default function OtherUnionStock({ owner }: { owner: ReactNode }) {
  const blank = { entry_date: getLocalTodayIso(), party: '', product_id: '', entry_type: 'receipt', qty: '', fat_pct: '', snf_pct: '', remarks: '' };
  const [form, setForm] = useState(blank);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancel, setCancel] = useState<PartyEntry | null>(null);
  const load = useCallback(async () => {
    try { setData((await api.get<Data>('/mfg/party-stock')).data); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the other unions\' stock.')); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const send = async (request: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await request(); await load(); return true; } catch (err) { setError(getApiErrorMessage(err, 'Could not save.')); return false; } finally { setBusy(false); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await send(() => api.post('/mfg/party-stock', form))) setForm({ ...form, qty: '', remarks: '' });
  };
  const input = (k: keyof typeof blank, type = 'text', required = false) => (
    <input type={type} className="field-input" value={form[k]} required={required} inputMode={['qty', 'fat_pct', 'snf_pct'].includes(k) ? 'decimal' : undefined} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
  );
  const columns: DataColumn<PartyEntry>[] = [
    { key: 'date', header: 'Date', render: (r) => ddmmyyyy(r.entry_date) },
    { key: 'party', header: 'Union', render: (r) => r.party },
    { key: 'product', header: 'Product', render: (r) => data?.products.find((p) => p.id === Number(r.product_id))?.name ?? '' },
    { key: 'type', header: 'Type', render: (r) => r.entry_type },
    { key: 'qty', header: 'Quantity', align: 'right', render: (r) => n(Number(r.qty), 2) },
    { key: 'fat', header: 'Fat %', align: 'right', render: (r) => n(Number(r.fat_pct), 2) },
    { key: 'snf', header: 'SNF %', align: 'right', render: (r) => n(Number(r.snf_pct), 2) },
    { key: 'remarks', header: 'Remarks', render: (r) => r.remarks ?? '' },
    { key: 'action', header: 'Action', render: (r) => (r.cancelled ? 'Cancelled' : <button type="button" className="btn" onClick={() => setCancel(r)}>Cancel</button>) },
  ];
  return (
    <>
      {error && <ErrorBanner message={error} />}
      <FormBar onSubmit={save}>
        {owner}
        <Field label="Union">
          <input className="field-input" list="union-names" value={form.party} required onChange={(e) => setForm({ ...form, party: e.target.value })} />
          <datalist id="union-names">{(data?.parties ?? []).map((p) => <option key={p} value={p} />)}</datalist>
        </Field>
        <Field label="Product">
          <select className="field-input" value={form.product_id} onChange={(e) => setForm({ ...form, product_id: e.target.value })} required>
            <option value="">Choose...</option>
            {(data?.products ?? []).map((p) => <option key={p.id} value={p.id}>{`${p.name} (${p.unit})`}</option>)}
          </select>
        </Field>
        <Field label="Type" size="sm">
          <select className="field-input" value={form.entry_type} onChange={(e) => setForm({ ...form, entry_type: e.target.value })}>
            <option value="opening">Opening</option><option value="receipt">Receipt</option><option value="disposal">Disposal</option>
          </select>
        </Field>
        <Field label="Date">{input('entry_date', 'date', true)}</Field>
        <Field label="Quantity" size="sm">{input('qty', 'text', true)}</Field>
        <Field label="Fat %" size="sm">{input('fat_pct')}</Field>
        <Field label="SNF %" size="sm">{input('snf_pct')}</Field>
        <Field label="Note" size="grow">{input('remarks')}</Field>
        <button type="submit" className="btn btn-primary" disabled={busy}>Save</button>
      </FormBar>
      <h3>Balance today</h3>
      <OtherUnionBalances rows={data?.balances ?? []} />
      <h3>Entries</h3>
      <DataTable rows={data?.entries ?? []} columns={columns} getRowKey={(r) => String(r.id)} dense emptyMessage="No entries yet." />
      <ConfirmDialog open={!!cancel} title="Cancel entry" message="The entry stays on record, marked as cancelled." confirmLabel="Cancel entry" cancelLabel="Keep" danger
        onCancel={() => setCancel(null)} onConfirm={() => { const id = cancel!.id; setCancel(null); void send(() => api.post(`/mfg/party-stock/${id}/cancel`)); }} />
    </>
  );
}
