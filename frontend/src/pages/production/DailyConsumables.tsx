import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { ddmmyyyy, getLocalTodayIso, triggerBlobDownload, formatNumber as n } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Field, FormBar } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';

interface Item { id: number; name: string; unit: string; opening: number; received: number; used: number; gain: number; closing: number; per_day: number }
interface Day { date: string; used: Record<string, number> }
interface Data { items: Item[]; days: Day[] }

const q = (v: number) => n(v, Number.isInteger(v) ? 0 : 2);
const HEADS: Array<[keyof Item, string]> = [['name', 'Item'], ['unit', 'Unit'], ['opening', 'Opening'], ['received', 'Received'], ['used', 'Used'], ['gain', 'Gain / loss'], ['closing', 'Balance'], ['per_day', 'Used per day']];
const show = (v: string | number) => (typeof v === 'number' ? q(v) : v);

/** What was used each day and what is left, read from the stock entries; nothing is typed here. */
export default function DailyConsumables() {
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setData(null); setError('');
    api.get<Data>('/mfg/consumables', { params: { from, to } })
      .then((r) => { if (live) setData(r.data); })
      .catch((err) => { if (live) setError(getApiErrorMessage(err, 'Could not load the consumables.')); });
    return () => { live = false; };
  }, [from, to]);

  const download = async () => {
    setError('');
    try { await triggerBlobDownload('/mfg/consumables/xlsx', { from, to }, `Consumables_${from}_${to}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); }
  };
  const downloadPdf = () => downloadTableAsPdf({
    title: 'Daily Consumables', subtitle: `${ddmmyyyy(from)} to ${ddmmyyyy(to)}`, headers: HEADS.map(([, label]) => label),
    rows: (data?.items ?? []).map((i) => HEADS.map(([k]) => show(i[k]))), filename: `Consumables_${from}_${to}.pdf`,
  });

  const items = data?.items ?? [];
  const loading = !data && !error;
  const columns = HEADS.map(([key, label], at): DataColumn<Item> => ({ key, header: label, align: at > 1 ? 'right' : undefined, render: (i) => show(i[key]) }));
  const dayColumns: DataColumn<Day>[] = [
    { key: 'date', header: 'Date', render: (d) => ddmmyyyy(d.date) },
    ...items.map((i): DataColumn<Day> => ({ key: String(i.id), header: `${i.name} (${i.unit})`, align: 'right', render: (d) => (d.used[i.id] ? q(d.used[i.id]) : '-') })),
  ];

  return (
    <Page>
      <PageHeader title="Daily Consumables" subtitle="Films, pouches, acids, boards and crates: used each day and balance in stock.">
        <button type="button" className="btn btn-primary" disabled={!data} onClick={() => void download()}>Download Excel</button>
        <button type="button" className="btn-secondary" disabled={!data} onClick={downloadPdf}>Download PDF</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <div className="card form-bar"><span>Nothing is typed here. Opening, receipt and used entries are made in <Link to="/production/ledger">Product Ledgers</Link> or on the <Link to="/production/stock">Stock</Link> page; packing and vehicle loading count by themselves.</span></div>
      <FormBar onSubmit={(e) => e.preventDefault()}>
        <Field label="From"><input type="date" className="field-input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="field-input" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></Field>
      </FormBar>
      <h3>Stock and usage</h3>
      <DataTable rows={items} columns={columns} getRowKey={(i) => String(i.id)} loading={loading} dense searchable={false} paginate={false} emptyMessage="No consumable item yet. Add it on the Products page." />
      <h3>Used day wise</h3>
      <DataTable rows={data?.days ?? []} columns={dayColumns} getRowKey={(d) => d.date} loading={loading} dense searchable={false} paginate={false} emptyMessage="Nothing used in this period." />
    </Page>
  );
}
