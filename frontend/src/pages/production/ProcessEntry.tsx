import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { ddmmyyyy, getLocalTodayIso, formatNumber as n } from '../../lib/format';
import { ConfirmDialog, ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Field, FormBar, GridCard } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';

interface Product { id: number; name: string; unit: string; kind: string; stock: number; fat_pct: number; snf_pct: number }
interface ProcessType { id: number; name: string; is_active: boolean; product_id: number | null; input_ids: number[] }
interface Line { side: 'in' | 'out'; name: string; unit: string; qty: number }
interface Entry { id: number; conv_no: string; entry_date: string; process_id: number; lines: Line[]; status: string; remarks: string | null; created_by_name: string | null }
interface Screen { types: ProcessType[]; products: Product[]; entries: Entry[] }
interface Row { product_id: string; qty: string; fat_pct: string; snf_pct: string }

const blankRow = (): Row => ({ product_id: '', qty: '', fat_pct: '', snf_pct: '' });
type Send = (request: () => Promise<unknown>, done: string) => Promise<boolean>;

/** A line with the product chosen; what is in stock is offered as the fat and SNF of what is used. */
function lineFor(p: Product | undefined, used: boolean): Row {
  if (!p) return blankRow();
  const known = used && p.stock > 0;
  return { product_id: String(p.id), qty: '', fat_pct: known ? p.fat_pct.toFixed(2) : '', snf_pct: known ? p.snf_pct.toFixed(2) : '' };
}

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
                  <select className="cell-input l" style={{ minWidth: 240 }} value={row.product_id} aria-label={`${title} product ${i + 1}`} onChange={(e) => {
                    const next = products.find((x) => x.id === Number(e.target.value));
                    change(i, { ...lineFor(next, title === 'Used'), qty: row.qty });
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
      <button type="button" className="btn btn-secondary btn-sm" style={{ margin: 12 }} onClick={() => setRows([...rows, blankRow()])}>+ Add line</button>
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
  const choose = (id: string) => {
    setProcess(id);
    const t = data.types.find((x) => x.id === Number(id));
    const find = (pid: number | null) => data.products.find((p) => p.id === pid);
    setUsed(t ? t.input_ids.map((pid) => lineFor(find(pid), true)) : [blankRow()]);
    setGot([lineFor(find(t?.product_id ?? null), false)]);
  };
  const filled = (rows: Row[]) => rows.filter((r) => r.product_id || r.qty);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await send(() => api.post('/mfg/process', { entry_date: date, process_id: Number(process), remarks, inputs: filled(used), outputs: filled(got) }), 'Saved. Stock is updated.')) {
      choose(process); setRemarks('');
    }
  };
  const columns: DataColumn<Entry>[] = [
    { key: 'no', header: 'No', render: (r) => r.conv_no },
    { key: 'date', header: 'Date', render: (r) => ddmmyyyy(r.entry_date) },
    { key: 'process', header: 'Made', render: (r) => data.types.find((t) => t.id === Number(r.process_id))?.name ?? '' },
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
      {!data.types.some((t) => t.is_active && t.product_id) && <div className="card form-bar"><span>No product has a process yet. Open <Link to="/production/products">Products</Link>, add or open the product (butter, ghee, khoa…) and choose what it is made from.</span></div>}
      <FormBar onSubmit={save}>
        <Field label="Date"><input type="date" className="field-input" value={date} max={getLocalTodayIso()} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Product made">
          <select className="field-input" value={process} onChange={(e) => choose(e.target.value)} required>
            <option value="">Choose...</option>
            {data.types.filter((t) => t.is_active && t.product_id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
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

/** One entry screen for every product made by a process. The processes come from the Products page. */
export default function ProcessEntry() {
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
      {data && <EntryTab data={data} send={send} />}
    </Page>
  );
}
