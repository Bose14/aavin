import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { ddmmyyyy, getLocalTodayIso, formatNumber as n } from '../../lib/format';
import { ConfirmDialog, ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Field, FormBar, GridCard } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';

interface Product { id: number; name: string; unit: string; kind: string; stock: number; fat_pct: number; snf_pct: number }
interface ProcessType { id: number; name: string; is_active: boolean; norm_fat_loss_pct: number | null; norm_snf_loss_pct: number | null }
interface Line { side: 'in' | 'out'; name: string; unit: string; qty: number }
interface Entry { id: number; conv_no: string; entry_date: string; process_id: number; lines: Line[]; status: string; remarks: string | null; created_by_name: string | null }
interface PartyEntry { id: number; entry_date: string; party: string; product_id: number; entry_type: string; qty: number; fat_pct: number; snf_pct: number; remarks: string | null; cancelled: boolean }
interface Screen { types: ProcessType[]; products: Product[]; entries: Entry[]; capacities: Array<{ product_id: number; per_day: number }>; party_entries: PartyEntry[]; can_edit: boolean }
interface Row { product_id: string; qty: string; fat_pct: string; snf_pct: string }

const blankRow = (): Row => ({ product_id: '', qty: '', fat_pct: '', snf_pct: '' });
const VIEWS = [['entry', 'Process entry'], ['party', 'Other union stock'], ['setup', 'Setup']] as const;
/** Processes most dairies run; any other name can be typed. */
const SUGGESTED = ['Butter churning', 'Ghee making', 'SMP making', 'Khoa making', 'Paneer making', 'Ice cream making', 'Ghee tin filling', 'Butter packing'];
type Send = (request: () => Promise<unknown>, done: string) => Promise<boolean>;

/** What a process used and what it gave. */
function Lines({ title, rows, setRows, products }: { title: string; rows: Row[]; setRows: (r: Row[]) => void; products: Product[] }) {
  const change = (i: number, patch: Partial<Row>) => setRows(rows.map((r, x) => (x === i ? { ...r, ...patch } : r)));
  return (
    <GridCard title={title}>
      <table className="data-grid">
        <thead><tr><th className="l">Product</th><th>Quantity</th><th>Fat %</th><th>SNF %</th><th /></tr></thead>
        <tbody>
          {rows.map((row, i) => {
            const p = products.find((x) => x.id === Number(row.product_id));
            const counted = p && (p.unit.toLowerCase() === 'nos' || p.kind === 'consumable');
            return (
              <tr key={i}>
                <td className="l">
                  <select className="cell-input" value={row.product_id} aria-label={`${title} product ${i + 1}`} onChange={(e) => {
                    const next = products.find((x) => x.id === Number(e.target.value));
                    // what is in stock is offered as the fat and SNF of what is used
                    const known = title === 'Used' && next && next.stock > 0;
                    change(i, { product_id: e.target.value, fat_pct: known ? next.fat_pct.toFixed(2) : '', snf_pct: known ? next.snf_pct.toFixed(2) : '' });
                  }}>
                    <option value="">Choose...</option>
                    {products.map((x) => <option key={x.id} value={x.id}>{`${x.name} (${x.unit})${title === 'Used' ? ` - ${n(x.stock, 1)} in stock` : ''}`}</option>)}
                  </select>
                </td>
                {(['qty', 'fat_pct', 'snf_pct'] as const).map((k) => (
                  <td key={k}><input className="cell-input" inputMode="decimal" value={counted && k !== 'qty' ? '' : row[k]} disabled={counted && k !== 'qty'} aria-label={`${title} ${k} ${i + 1}`} onChange={(e) => change(i, { [k]: e.target.value })} /></td>
                ))}
                <td>{rows.length > 1 && <button type="button" className="btn" onClick={() => setRows(rows.filter((_, x) => x !== i))}>Remove</button>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button type="button" className="btn" style={{ margin: 12 }} onClick={() => setRows([...rows, blankRow()])}>+ Add line</button>
    </GridCard>
  );
}

function EntryTab({ data, send }: { data: Screen; send: Send }) {
  const [date, setDate] = useState(getLocalTodayIso());
  const [process, setProcess] = useState('');
  const [remarks, setRemarks] = useState('');
  const [used, setUsed] = useState<Row[]>([blankRow()]);
  const [got, setGot] = useState<Row[]>([blankRow()]);
  const [cancel, setCancel] = useState<Entry | null>(null);
  const filled = (rows: Row[]) => rows.filter((r) => r.product_id || r.qty);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await send(() => api.post('/mfg/process', { entry_date: date, process_id: Number(process), remarks, inputs: filled(used), outputs: filled(got) }), 'Saved. Stock is updated.')) {
      setUsed([blankRow()]); setGot([blankRow()]); setRemarks('');
    }
  };
  const columns: DataColumn<Entry>[] = [
    { key: 'no', header: 'No', render: (r) => r.conv_no },
    { key: 'date', header: 'Date', render: (r) => ddmmyyyy(r.entry_date) },
    { key: 'process', header: 'Process', render: (r) => data.types.find((t) => t.id === Number(r.process_id))?.name ?? '' },
    { key: 'used', header: 'Used', render: (r) => r.lines.filter((l) => l.side === 'in').map((l) => `${l.name} ${n(l.qty, 1)} ${l.unit}`).join(', ') },
    { key: 'got', header: 'Got', render: (r) => r.lines.filter((l) => l.side === 'out').map((l) => `${l.name} ${n(l.qty, 1)} ${l.unit}`).join(', ') },
    { key: 'by', header: 'By', render: (r) => r.created_by_name ?? '' },
    {
      key: 'action', header: 'Action', render: (r) => (r.status === 'cancelled' ? 'Cancelled' : (
        <button type="button" className="btn" onClick={() => setCancel(r)}>Cancel</button>
      )),
    },
  ];
  return (
    <>
      {!data.types.some((t) => t.is_active) && <div className="card form-bar">Add your processes under Setup first.</div>}
      <FormBar onSubmit={save}>
        <Field label="Date"><input type="date" className="field-input" value={date} max={getLocalTodayIso()} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Process">
          <select className="field-input" value={process} onChange={(e) => setProcess(e.target.value)} required>
            <option value="">Choose...</option>
            {data.types.filter((t) => t.is_active).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        <Field label="Remarks" size="grow"><input className="field-input" value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
        <button type="submit" className="btn btn-primary">Save entry</button>
      </FormBar>
      <Lines title="Used" rows={used} setRows={setUsed} products={data.products} />
      <Lines title="Got" rows={got} setRows={setGot} products={data.products} />
      <DataTable rows={data.entries} columns={columns} getRowKey={(r) => String(r.id)} dense emptyMessage="No entries yet." />
      <ConfirmDialog open={!!cancel} title="Cancel entry" message={`Cancel ${cancel?.conv_no ?? ''}? The stock is put back.`} confirmLabel="Cancel entry" cancelLabel="Keep" danger
        onCancel={() => setCancel(null)} onConfirm={() => { const id = cancel!.id; setCancel(null); void send(() => api.post(`/mfg/process/${id}/cancel`), 'Cancelled.'); }} />
    </>
  );
}

function PartyTab({ data, send }: { data: Screen; send: Send }) {
  const blank = { entry_date: getLocalTodayIso(), party: '', product_id: '', entry_type: 'receipt', qty: '', fat_pct: '', snf_pct: '', remarks: '' };
  const [form, setForm] = useState(blank);
  const [cancel, setCancel] = useState<PartyEntry | null>(null);
  const input = (k: keyof typeof blank, type = 'text') => (
    <input type={type} className="field-input" value={form[k]} inputMode={['qty', 'fat_pct', 'snf_pct'].includes(k) ? 'decimal' : undefined} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
  );
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await send(() => api.post('/mfg/process/party', form), 'Saved.')) setForm({ ...blank, party: form.party, entry_date: form.entry_date });
  };
  const columns: DataColumn<PartyEntry>[] = [
    { key: 'date', header: 'Date', render: (r) => ddmmyyyy(r.entry_date) },
    { key: 'party', header: 'Union / party', render: (r) => r.party },
    { key: 'product', header: 'Product', render: (r) => data.products.find((p) => p.id === Number(r.product_id))?.name ?? '' },
    { key: 'type', header: 'Type', render: (r) => r.entry_type },
    { key: 'qty', header: 'Quantity', align: 'right', render: (r) => n(Number(r.qty), 2) },
    { key: 'fat', header: 'Fat %', align: 'right', render: (r) => n(Number(r.fat_pct), 2) },
    { key: 'snf', header: 'SNF %', align: 'right', render: (r) => n(Number(r.snf_pct), 2) },
    { key: 'remarks', header: 'Remarks', render: (r) => r.remarks ?? '' },
    {
      key: 'action', header: 'Action', render: (r) => (r.cancelled ? 'Cancelled' : (
        <button type="button" className="btn" onClick={() => setCancel(r)}>Cancel</button>
      )),
    },
  ];
  return (
    <>
      <div className="card form-bar">Stock held for another union or federation. It is a separate account and does not change your own stock.</div>
      <FormBar onSubmit={save}>
        <Field label="Date">{input('entry_date', 'date')}</Field>
        <Field label="Union / party">{input('party')}</Field>
        <Field label="Product">
          <select className="field-input" value={form.product_id} onChange={(e) => setForm({ ...form, product_id: e.target.value })} required>
            <option value="">Choose...</option>
            {data.products.map((p) => <option key={p.id} value={p.id}>{`${p.name} (${p.unit})`}</option>)}
          </select>
        </Field>
        <Field label="Type" size="sm">
          <select className="field-input" value={form.entry_type} onChange={(e) => setForm({ ...form, entry_type: e.target.value })}>
            <option value="opening">Opening</option><option value="receipt">Receipt</option><option value="disposal">Disposal</option>
          </select>
        </Field>
        <Field label="Quantity" size="sm">{input('qty')}</Field>
        <Field label="Fat %" size="sm">{input('fat_pct')}</Field>
        <Field label="SNF %" size="sm">{input('snf_pct')}</Field>
        <Field label="Remarks" size="grow">{input('remarks')}</Field>
        <button type="submit" className="btn btn-primary">Save</button>
      </FormBar>
      <DataTable rows={data.party_entries} columns={columns} getRowKey={(r) => String(r.id)} dense emptyMessage="No entries yet." />
      <ConfirmDialog open={!!cancel} title="Cancel entry" message="The entry stays on record, marked as cancelled." confirmLabel="Cancel entry" cancelLabel="Keep" danger
        onCancel={() => setCancel(null)} onConfirm={() => { const id = cancel!.id; setCancel(null); void send(() => api.post(`/mfg/process/party/${id}/cancel`), 'Cancelled.'); }} />
    </>
  );
}

function SetupTab({ data, send }: { data: Screen; send: Send }) {
  const blank = { id: 0, name: '', norm_fat_loss_pct: '', norm_snf_loss_pct: '', is_active: true };
  const [type, setType] = useState(blank);
  const [cap, setCap] = useState({ product_id: '', per_day: '' });
  if (!data.can_edit) return <div className="card form-bar">Only the admin or the production head can change the setup.</div>;
  const saveType = async (e: FormEvent) => {
    e.preventDefault();
    if (await send(() => api.put('/mfg/process/types', type), 'Process saved.')) setType(blank);
  };
  const saveCap = async (e: FormEvent) => {
    e.preventDefault();
    if (await send(() => api.put('/mfg/process/capacity', cap), 'Capacity saved.')) setCap({ product_id: '', per_day: '' });
  };
  return (
    <>
      <FormBar onSubmit={saveType}>
        <Field label="Process name" size="grow">
          <input className="field-input" list="process-names" value={type.name} onChange={(e) => setType({ ...type, name: e.target.value })} required />
          <datalist id="process-names">{SUGGESTED.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label="Fat loss norm %" size="sm"><input className="field-input" inputMode="decimal" value={type.norm_fat_loss_pct} onChange={(e) => setType({ ...type, norm_fat_loss_pct: e.target.value })} /></Field>
        <Field label="SNF loss norm %" size="sm"><input className="field-input" inputMode="decimal" value={type.norm_snf_loss_pct} onChange={(e) => setType({ ...type, norm_snf_loss_pct: e.target.value })} /></Field>
        <Field label="In use" size="sm"><input type="checkbox" checked={type.is_active} onChange={(e) => setType({ ...type, is_active: e.target.checked })} /></Field>
        <button type="submit" className="btn btn-primary">{type.id ? 'Update process' : 'Add process'}</button>
      </FormBar>
      <DataTable rows={data.types} getRowKey={(r) => String(r.id)} dense searchable={false} paginate={false} emptyMessage="No processes yet."
        columns={[
          { key: 'name', header: 'Process', render: (r: ProcessType) => r.name },
          { key: 'fat', header: 'Fat loss norm %', align: 'right', render: (r: ProcessType) => r.norm_fat_loss_pct ?? '-' },
          { key: 'snf', header: 'SNF loss norm %', align: 'right', render: (r: ProcessType) => r.norm_snf_loss_pct ?? '-' },
          { key: 'use', header: 'In use', render: (r: ProcessType) => (r.is_active ? 'Yes' : 'No') },
          { key: 'action', header: 'Action', render: (r: ProcessType) => <button type="button" className="btn" onClick={() => setType({ id: r.id, name: r.name, norm_fat_loss_pct: String(r.norm_fat_loss_pct ?? ''), norm_snf_loss_pct: String(r.norm_snf_loss_pct ?? ''), is_active: r.is_active })}>Edit</button> },
        ]} />
      <FormBar onSubmit={saveCap}>
        <Field label="Plant capacity: product" size="grow">
          <select className="field-input" value={cap.product_id} onChange={(e) => setCap({ ...cap, product_id: e.target.value })} required>
            <option value="">Choose...</option>
            {data.products.map((p) => <option key={p.id} value={p.id}>{`${p.name} (${p.unit})`}</option>)}
          </select>
        </Field>
        <Field label="Capacity per day" size="sm"><input className="field-input" inputMode="decimal" value={cap.per_day} onChange={(e) => setCap({ ...cap, per_day: e.target.value })} required /></Field>
        <button type="submit" className="btn btn-primary">Save capacity</button>
      </FormBar>
      <DataTable rows={data.capacities} getRowKey={(r) => String(r.product_id)} dense searchable={false} paginate={false} emptyMessage="No capacity entered."
        columns={[
          { key: 'product', header: 'Product', render: (r) => data.products.find((p) => p.id === Number(r.product_id))?.name ?? '' },
          { key: 'per', header: 'Capacity per day', align: 'right', render: (r) => n(Number(r.per_day), 2) },
        ]} />
    </>
  );
}

/** One entry screen for every process, the stock held for other unions, and the processes and capacities of the dairy. */
export default function ProcessEntry() {
  const [view, setView] = useState<typeof VIEWS[number][0]>('entry');
  const [data, setData] = useState<Screen | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    try { setData((await api.get<Screen>('/mfg/process')).data); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the process entries.')); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const send: Send = async (request, done) => {
    setError(''); setNotice('');
    try { await request(); setNotice(done); await load(); return true; } catch (err) { setError(getApiErrorMessage(err, 'Could not save.')); return false; }
  };
  return (
    <Page>
      <PageHeader title="Process Entry" subtitle="Churning, ghee, powder, khoa, paneer, ice cream, tin filling: what was used and what was got." />
      {error && <ErrorBanner message={error} />}
      {notice && <div className="card form-bar" role="status">{notice}</div>}
      <div className="tab-bar">
        {VIEWS.map(([key, label]) => <button key={key} type="button" className={`tab${view === key ? ' active' : ''}`} onClick={() => setView(key)}>{label}</button>)}
      </div>
      {data && view === 'entry' && <EntryTab data={data} send={send} />}
      {data && view === 'party' && <PartyTab data={data} send={send} />}
      {data && view === 'setup' && <SetupTab data={data} send={send} />}
    </Page>
  );
}
