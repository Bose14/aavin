import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { ddmmyyyy, getLocalTodayIso, triggerBlobDownload, formatNumber as n } from '../../lib/format';
import { ConfirmDialog, ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Field, FormBar } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';

interface MilkLine { date: string; from: string; destination: string; product: string; vehicle: string; dc_number: string; qty: number; unit: string; fat_pct: number; snf_pct: number; kg_fat: number; kg_snf: number }
interface SachetLine { date: string; product: string; nos: number; litres: number }
interface ReceiptLine { id: number; date: string; product: string; qty: number; unit: string; kg: number; kg_fat: number; kg_snf: number; note: string; cancelled: boolean }
interface Data { bulk: MilkLine[]; sachet: SachetLine[]; conversion: MilkLine[]; receipts: ReceiptLine[]; products: Array<{ id: number; name: string; unit: string }> }

const TITLES: Record<string, [string, string]> = {
  bulk: ['Bulk Milk Sale', 'Milk sent out in bulk: tankers marked Sales (or with no mode), vehicle loads and despatch entries.'],
  sachet: ['Sachet Sale', 'Pouches loaded for sale, day by day.'],
  receipt: ['Conversion Receipt', 'Products received back from conversion (saving adds them to stock), and the milk and cream sent out for it.'],
};

function num<T>(key: string, header: string, rows: T[], get: (r: T) => number, dp = 2, total = true): DataColumn<T> {
  return { key, header, align: 'right', render: (r) => n(get(r), dp), footerCell: total ? <strong>{n(rows.reduce((a, r) => a + get(r), 0), dp)}</strong> : undefined };
}

function MilkTable({ rows, loading }: { rows: MilkLine[]; loading: boolean }) {
  const columns: DataColumn<MilkLine>[] = [
    { key: 'date', header: 'Date', render: (r) => ddmmyyyy(r.date), footerCell: <strong>Total</strong> },
    { key: 'from', header: 'From', render: (r) => r.from },
    { key: 'to', header: 'To', render: (r) => r.destination },
    { key: 'product', header: 'Product', render: (r) => r.product },
    { key: 'vehicle', header: 'Vehicle / trip', render: (r) => r.vehicle },
    { key: 'dc', header: 'DC No', render: (r) => r.dc_number },
    num('qty', 'Quantity', rows, (r) => r.qty),
    { key: 'unit', header: 'Unit', render: (r) => r.unit },
    num('fat', 'Fat %', rows, (r) => r.fat_pct, 2, false), num('snf', 'SNF %', rows, (r) => r.snf_pct, 2, false),
    num('kf', 'Fat KG', rows, (r) => r.kg_fat), num('ks', 'SNF KG', rows, (r) => r.kg_snf),
  ];
  return <DataTable rows={rows} columns={columns} getRowKey={(r) => `${r.date}-${r.destination}-${r.product}-${r.vehicle}-${r.dc_number}-${r.qty}`} loading={loading} dense paginate={false} showTotalsRow emptyMessage="Nothing in this period." />;
}

/** One part of the stock statement, or all products together. */
function Section({ part }: { part: string }) {
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cancel, setCancel] = useState<ReceiptLine | null>(null);
  const blank = { entry_date: today, product_id: '', qty: '', fat_pct: '', snf_pct: '', from_party: '', remarks: '' };
  const [form, setForm] = useState(blank);

  const load = useCallback(async () => {
    try { setError(''); setData((await api.get<Data>('/mfg/stock-sections', { params: { from, to } })).data); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the statement.')); }
  }, [part, from, to]);
  useEffect(() => { void load(); }, [load]);

  const send = async (request: () => Promise<unknown>, done: string) => {
    setError(''); setNotice('');
    try { await request(); setNotice(done); await load(); return true; } catch (err) { setError(getApiErrorMessage(err, 'Could not save.')); return false; }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await send(() => api.post('/mfg/stock-sections/conversion-receipt', { ...form, product_id: Number(form.product_id) }), 'Saved. Stock is updated.')) setForm({ ...blank, from_party: form.from_party });
  };
  const download = async () => {
    setError('');
    try { await triggerBlobDownload('/mfg/stock-sections/xlsx', { from, to }, `Stock_statement_${from}_${to}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); }
  };
  const input = (k: keyof typeof blank, type = 'text') => <input type={type} className="field-input" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />;

  const [title, subtitle] = TITLES[part];
  const loading = !data && !error;
  const sachet = data?.sachet ?? [];
  const receipts = data?.receipts ?? [];
  const live = receipts.filter((r) => !r.cancelled);

  return (
    <Page>
      <PageHeader title={title} subtitle={subtitle}>
        <button type="button" className="btn btn-primary" disabled={!data} onClick={() => void download()}>Download Excel</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      {notice && <div className="card form-bar" role="status">{notice}</div>}
      <FormBar onSubmit={(e) => e.preventDefault()}>
        <Field label="From"><input type="date" className="field-input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="field-input" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></Field>
      </FormBar>
      {part === 'bulk' && <MilkTable rows={data?.bulk ?? []} loading={loading} />}
      {part === 'sachet' && (
        <DataTable rows={sachet} getRowKey={(r) => `${r.date}-${r.product}`} loading={loading} dense paginate={false} showTotalsRow emptyMessage="No pouches sold in this period."
          columns={[
            { key: 'date', header: 'Date', render: (r: SachetLine) => ddmmyyyy(r.date), footerCell: <strong>Total</strong> },
            { key: 'product', header: 'Pouch', render: (r: SachetLine) => r.product },
            num('nos', 'Nos', sachet, (r) => r.nos, 0), num('l', 'Litres', sachet, (r) => r.litres),
          ]} />
      )}
      {part === 'receipt' && (
        <>
          <div className="card form-bar"><span>Product not in the list? Add it on the <Link to="/production/products">Products</Link> page.</span></div>
          <FormBar onSubmit={save}>
            <Field label="Date">{input('entry_date', 'date')}</Field>
            <Field label="Product">
              <select className="field-input" value={form.product_id} onChange={(e) => setForm({ ...form, product_id: e.target.value })} required>
                <option value="">Choose...</option>
                {(data?.products ?? []).map((p) => <option key={p.id} value={p.id}>{`${p.name} (${p.unit})`}</option>)}
              </select>
            </Field>
            <Field label="Quantity" size="sm">{input('qty')}</Field>
            <Field label="Fat %" size="sm">{input('fat_pct')}</Field>
            <Field label="SNF %" size="sm">{input('snf_pct')}</Field>
            <Field label="Received from">{input('from_party')}</Field>
            <Field label="Remarks" size="grow">{input('remarks')}</Field>
            <button type="submit" className="btn btn-primary">Save receipt</button>
          </FormBar>
          <DataTable rows={receipts} getRowKey={(r) => String(r.id)} loading={loading} dense paginate={false} showTotalsRow emptyMessage="No conversion receipt in this period."
            columns={[
              { key: 'date', header: 'Date', render: (r: ReceiptLine) => ddmmyyyy(r.date), footerCell: <strong>Total</strong> },
              { key: 'product', header: 'Product', render: (r: ReceiptLine) => r.product },
              { key: 'qty', header: 'Quantity', align: 'right', render: (r: ReceiptLine) => `${n(r.qty, 2)} ${r.unit}` },
              { key: 'fat', header: 'Fat KG', align: 'right', render: (r: ReceiptLine) => n(r.kg_fat, 2), footerCell: <strong>{n(live.reduce((a, r) => a + r.kg_fat, 0), 2)}</strong> },
              { key: 'snf', header: 'SNF KG', align: 'right', render: (r: ReceiptLine) => n(r.kg_snf, 2), footerCell: <strong>{n(live.reduce((a, r) => a + r.kg_snf, 0), 2)}</strong> },
              { key: 'note', header: 'From / remarks', render: (r: ReceiptLine) => r.note },
              { key: 'action', header: 'Action', render: (r: ReceiptLine) => (r.cancelled ? 'Cancelled' : <button type="button" className="btn" onClick={() => setCancel(r)}>Cancel</button>) },
            ]} />
          <h3>Sent for conversion</h3>
          <MilkTable rows={data?.conversion ?? []} loading={loading} />
        </>
      )}
      <ConfirmDialog open={!!cancel} title="Cancel receipt" message={`Cancel the receipt of ${cancel?.product ?? ''}? The stock is taken back out.`} confirmLabel="Cancel receipt" cancelLabel="Keep" danger
        onCancel={() => setCancel(null)} onConfirm={() => { const id = cancel!.id; setCancel(null); void send(() => api.post(`/mfg/stock-sections/conversion-receipt/${id}/cancel`), 'Cancelled.'); }} />
    </Page>
  );
}

export default function StockSection() {
  const { part = '' } = useParams();
  // Conversion is now on the Conversion Receipt page; an old link to any removed part still lands somewhere useful
  if (part === 'conversion') return <Navigate to="/production/stock-statement/receipt" replace />;
  return TITLES[part] ? <Section key={part} part={part} /> : <Navigate to="/production/stock-statement/bulk" replace />;
}
