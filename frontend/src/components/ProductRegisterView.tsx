import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { ddmmyyyy, getLocalTodayIso, triggerBlobDownload, formatNumber as n } from '../lib/format';
import { downloadTableAsPdf } from '../lib/pdfExport';
import { LedgerEntries } from './LedgerEntries';
import type { LedgerEntry } from './LedgerEntries';
import { ErrorBanner } from './UiPrimitives';
import { DataTable } from './DataTable';
import SearchSelect from './SearchSelect';
import { Field, FormBar } from './FormKit';
import type { DataColumn } from './DataTable';

interface Amount { qty: number; fat: number; snf: number }
interface Head { key: string; label: string; side: 'receipt' | 'disposal' }
interface Line { date: string; opening: Amount; values: Record<string, Amount>; received: Amount; disposed: Amount; gain: Amount; closing: Amount }
interface Register { product: { id: number; code: string; name: string; unit: string; kind: string | null }; entries: LedgerEntry[]; products: Array<{ id: number; name: string }>; heads: Head[]; days: Line[]; total: Line }

/** One product's ledger: a line per date, receipts by source and disposals by destination. `entry` lets entries be typed. */
export function ProductRegisterView({ entry = false }: { entry?: boolean } = {}) {
  const [from, setFrom] = useState(`${getLocalTodayIso().slice(0, 8)}01`);
  const [to, setTo] = useState(getLocalTodayIso());
  const [productId, setProductId] = useState('');
  const [measure, setMeasure] = useState<keyof Amount>('qty');
  const [data, setData] = useState<Register | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const params = useCallback(() => ({ from, to, ...(entry ? { all: '1' } : {}), ...(productId ? { product_id: productId } : {}) }), [from, to, productId, entry]);
  const [version, setVersion] = useState(0); // bumped after an entry is saved or cancelled
  useEffect(() => {
    let live = true;
    setError('');
    api.get<Register>('/mfg/product-register', { params: params() })
      .then((r) => { if (live) setData(r.data); })
      .catch((err) => { if (live) setError(getApiErrorMessage(err, 'Could not load the register.')); });
    return () => { live = false; };
  }, [params, version]);
  const download = async () => {
    setBusy(true); setError('');
    try { await triggerBlobDownload('/mfg/product-register/xlsx', params(), `Register_${data?.product.code}_${from}_${to}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };

  // the previous product's figures are never shown under a new choice
  const choose = (set: (v: string) => void) => (v: string) => { setData(null); set(v); };

  const dp = measure === 'qty' && data?.product.unit.toLowerCase() === 'nos' ? 0 : 2;
  const col = (key: string, header: string, get: (l: Line) => number): DataColumn<Line> => ({
    key, header, align: 'right', render: (l) => (get(l) ? n(get(l), dp) : '-'), footerCell: data ? <strong>{n(get(data.total), dp)}</strong> : undefined,
  });
  const heads = (side: Head['side']) => (data?.heads ?? []).filter((h) => h.side === side).map((h) => col(h.key, h.label, (l) => l.values[h.key]?.[measure] ?? 0));
  const receipts = heads('receipt');
  const disposals = heads('disposal');
  const columns: DataColumn<Line>[] = [
    { key: 'date', header: 'Date', render: (l) => ddmmyyyy(l.date), footerCell: <strong>Total</strong> },
    col('opening', 'Opening', (l) => l.opening[measure]),
    ...receipts, col('received', 'Total', (l) => l.opening[measure] + l.received[measure]),
    ...disposals, col('disposed', 'Total', (l) => l.disposed[measure]),
    col('gain', 'Gain / loss', (l) => l.gain[measure]),
    col('closing', 'Closing', (l) => l.closing[measure]),
  ];

  const downloadPdf = () => {
    if (!data) return;
    const rec = data.heads.filter((h) => h.side === 'receipt');
    const dis = data.heads.filter((h) => h.side === 'disposal');
    const cells = (l: Line) => [
      l.opening[measure], ...rec.map((h) => l.values[h.key]?.[measure] ?? 0), l.opening[measure] + l.received[measure],
      ...dis.map((h) => l.values[h.key]?.[measure] ?? 0), l.disposed[measure], l.gain[measure], l.closing[measure],
    ].map((v) => n(v, dp));
    downloadTableAsPdf({
      title: `${data.product.name} Ledger`,
      subtitle: `${ddmmyyyy(from)} to ${ddmmyyyy(to)} | ${measure === 'qty' ? data.product.unit : measure === 'fat' ? 'Fat KG' : 'SNF KG'}`,
      headers: ['Date', 'Opening', ...rec.map((h) => h.label), 'Total', ...dis.map((h) => h.label), 'Total disposals', 'Gain / loss', 'Closing'],
      rows: [...data.days.map((d) => [ddmmyyyy(d.date), ...cells(d)]), ['Total', ...cells(data.total)]],
      filename: `${data.product.code}_${from}_${to}.pdf`,
    });
  };

  return (
    <>
      {error && <ErrorBanner message={error} />}
      {/* every product of the dairy is a long list, so it is picked by typing */}
      {entry && (
        <FormBar onSubmit={(e) => e.preventDefault()}>
          <Field label="Product">
            <SearchSelect style={{ width: 280 }} value={productId || String(data?.product.id ?? '')} onChange={(v) => v && choose(setProductId)(v)}
              options={(data?.products ?? []).map((p) => ({ value: String(p.id), label: p.name }))} />
          </Field>
        </FormBar>
      )}
      <DataTable
        rows={data?.days ?? []} columns={columns} getRowKey={(l) => l.date} loading={!data && !error}
        searchable={false} paginate={false} dense showTotalsRow
        headerGroups={[{ label: '', span: 2 }, { label: 'Receipts', span: receipts.length + 1 }, { label: 'Disposals', span: disposals.length + 1 }, { label: '', span: 2 }]}
        filters={[
          ...(entry ? [] : [{ key: 'product', label: 'Product', type: 'select', value: productId || String(data?.product.id ?? ''), onChange: choose(setProductId), options: (data?.products ?? []).map((p) => ({ value: String(p.id), label: p.name })) } as const]),
          { key: 'from', label: 'From', type: 'date', value: from, onChange: (v) => v && choose(setFrom)(v) },
          { key: 'to', label: 'To', type: 'date', value: to, onChange: (v) => v && choose(setTo)(v) },
          { key: 'show', label: 'Show', type: 'select', value: measure, onChange: (v) => setMeasure(v as keyof Amount), options: [{ value: 'qty', label: 'Quantity' }, { value: 'fat', label: 'Fat KG' }, { value: 'snf', label: 'SNF KG' }] },
        ]}
        filterActions={<>
          <button className="btn btn-primary" disabled={busy || !data} onClick={() => void download()}>{busy ? 'Preparing...' : 'Download Excel'}</button>
          <button className="btn-secondary" disabled={!data} onClick={downloadPdf}>Download PDF</button>
        </>}
      />
      {entry && data && <LedgerEntries key={data.product.id} product={data.product} entries={data.entries} onChanged={() => setVersion((v) => v + 1)} />}
    </>
  );
}
