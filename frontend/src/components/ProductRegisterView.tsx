import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { ddmmyyyy, getLocalTodayIso, triggerBlobDownload, formatNumber as n } from '../lib/format';
import { ErrorBanner } from './UiPrimitives';
import { DataTable } from './DataTable';
import type { DataColumn } from './DataTable';

interface Amount { qty: number; fat: number; snf: number }
interface Head { key: string; label: string; side: 'receipt' | 'disposal' }
interface Line { date: string; opening: Amount; values: Record<string, Amount>; received: Amount; disposed: Amount; gain: Amount; closing: Amount }
interface Register { product: { id: number; code: string; unit: string }; products: Array<{ id: number; name: string }>; heads: Head[]; days: Line[]; total: Line }

/** One product's ledger: a line per date, receipts by source and disposals by destination. */
export function ProductRegisterView({ section }: { section?: string } = {}) {
  const [from, setFrom] = useState(`${getLocalTodayIso().slice(0, 8)}01`);
  const [to, setTo] = useState(getLocalTodayIso());
  const [productId, setProductId] = useState('');
  const [measure, setMeasure] = useState<keyof Amount>('qty');
  const [data, setData] = useState<Register | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const params = useCallback(() => ({ from, to, ...(section ? { section } : {}), ...(productId ? { product_id: productId } : {}) }), [from, to, productId, section]);
  useEffect(() => {
    let live = true;
    setData(null); setError('');
    api.get<Register>('/mfg/product-register', { params: params() })
      .then((r) => { if (live) setData(r.data); })
      .catch((err) => { if (live) setError(getApiErrorMessage(err, 'Could not load the register.')); });
    return () => { live = false; };
  }, [params]);
  const download = async () => {
    setBusy(true); setError('');
    try { await triggerBlobDownload('/mfg/product-register/xlsx', params(), `Register_${data?.product.code}_${from}_${to}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };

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

  return (
    <>
      {error && <ErrorBanner message={error} />}
      <DataTable
        rows={data?.days ?? []} columns={columns} getRowKey={(l) => l.date} loading={!data && !error}
        searchable={false} paginate={false} dense showTotalsRow
        headerGroups={[{ label: '', span: 2 }, { label: 'Receipts', span: receipts.length + 1 }, { label: 'Disposals', span: disposals.length + 1 }, { label: '', span: 2 }]}
        filters={[
          { key: 'product', label: 'Product', type: 'select', value: productId || String(data?.product.id ?? ''), onChange: setProductId, options: (data?.products ?? []).map((p) => ({ value: String(p.id), label: p.name })) },
          { key: 'from', label: 'From', type: 'date', value: from, onChange: (v) => v && setFrom(v) },
          { key: 'to', label: 'To', type: 'date', value: to, onChange: (v) => v && setTo(v) },
          { key: 'show', label: 'Show', type: 'select', value: measure, onChange: (v) => setMeasure(v as keyof Amount), options: [{ value: 'qty', label: 'Quantity' }, { value: 'fat', label: 'Fat KG' }, { value: 'snf', label: 'SNF KG' }] },
        ]}
        filterActions={<button className="btn btn-primary" disabled={busy || !data} onClick={() => void download()}>{busy ? 'Preparing...' : 'Download Excel'}</button>}
      />
    </>
  );
}
