import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { triggerBlobDownload, formatNumber as n } from '../lib/format';
import { ErrorBanner } from './UiPrimitives';
import { DataTable } from './DataTable';
import type { DataColumn } from './DataTable';

interface Loss {
  month: string; process: string; in_fat: number; out_fat: number; loss_fat: number; loss_fat_pct: number; norm_fat: number | null;
  in_snf: number; out_snf: number; loss_snf: number; loss_snf_pct: number; norm_snf: number | null;
}
interface Capacity { month: string; product: string; unit: string; per_day: number; days: number; capacity: number; actual: number; used_pct: number }
interface Party { party: string; product: string; unit: string; opening: number; received: number; disposed: number; closing: number; closing_fat_kg: number; closing_snf_kg: number }
export type ProcessAuditKind = 'loss' | 'capacity' | 'parties';
interface Data { loss: Loss[]; capacity: Capacity[]; parties: Party[] }

function col<T>(key: string, header: string, get: (r: T) => number | null, dp = 2): DataColumn<T> {
  return { key, header, align: 'right', render: (r) => { const v = get(r); return v === null ? '-' : n(v, dp); } };
}
const text = <T,>(key: string, header: string, get: (r: T) => string): DataColumn<T> => ({ key, header, render: get });
/** Loss above the dairy's norm is shown in red. */
const lossCol = (key: string, header: string, get: (r: Loss) => number, norm: (r: Loss) => number | null): DataColumn<Loss> => ({
  key, header, align: 'right', render: (r) => { const limit = norm(r); return <span style={limit !== null && get(r) > limit ? { color: '#b91c1c', fontWeight: 700 } : undefined}>{n(get(r), 2)}</span>; },
});

/** Process loss, capacity use and other unions' stock for a financial year. */
export function ProcessAuditView({ year, kind }: { year: number; kind: ProcessAuditKind }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setData(null); setError('');
    api.get<Data>('/mfg/audit/process', { params: { year } })
      .then((r) => { if (live) setData(r.data); })
      .catch((err) => { if (live) setError(getApiErrorMessage(err, 'Could not load the report.')); });
    return () => { live = false; };
  }, [year]);
  const download = async () => {
    setError('');
    try { await triggerBlobDownload('/mfg/audit/process/xlsx', { year: String(year) }, `Process_register_${year}-${String(year + 1).slice(2)}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); }
  };
  const common = { searchable: false, paginate: false, dense: true, loading: !data && !error } as const;

  return (
    <>
      {error && <ErrorBanner message={error} />}
      <div><button type="button" className="btn" disabled={!data} onClick={() => void download()}>Download Excel (process, capacity, other unions)</button></div>
      {kind === 'loss' && (
        <DataTable<Loss> {...common} rows={data?.loss ?? []} getRowKey={(r) => `${r.month}-${r.process}`} emptyMessage="No process entries in this year."
          headerGroups={[{ label: '', span: 2 }, { label: 'Fat', span: 5 }, { label: 'SNF', span: 5 }]}
          columns={[
            text<Loss>('month', 'Month', (r) => r.month), text<Loss>('process', 'Process', (r) => r.process),
            col<Loss>('if', 'In KG', (r) => r.in_fat), col<Loss>('of', 'Out KG', (r) => r.out_fat), col<Loss>('lf', 'Loss KG', (r) => r.loss_fat),
            lossCol('lfp', 'Loss %', (r) => r.loss_fat_pct, (r) => r.norm_fat), col<Loss>('nf', 'Norm %', (r) => r.norm_fat),
            col<Loss>('is', 'In KG', (r) => r.in_snf), col<Loss>('os', 'Out KG', (r) => r.out_snf), col<Loss>('ls', 'Loss KG', (r) => r.loss_snf),
            lossCol('lsp', 'Loss %', (r) => r.loss_snf_pct, (r) => r.norm_snf), col<Loss>('ns', 'Norm %', (r) => r.norm_snf),
          ]} />
      )}
      {kind === 'capacity' && (
        <DataTable<Capacity> {...common} rows={data?.capacity ?? []} getRowKey={(r) => `${r.month}-${r.product}`} emptyMessage="Enter the capacity of each product under Process Entry, Setup."
          columns={[
            text<Capacity>('month', 'Month', (r) => r.month), text<Capacity>('product', 'Product', (r) => `${r.product} (${r.unit})`),
            col<Capacity>('pd', 'Capacity per day', (r) => r.per_day), col<Capacity>('days', 'Days', (r) => r.days, 0), col<Capacity>('cap', 'Capacity', (r) => r.capacity),
            col<Capacity>('act', 'Received / made', (r) => r.actual), col<Capacity>('pct', 'Used %', (r) => r.used_pct),
          ]} />
      )}
      {kind === 'parties' && (
        <DataTable<Party> {...common} rows={data?.parties ?? []} getRowKey={(r) => `${r.party}-${r.product}`} emptyMessage="No stock of another union entered."
          columns={[
            text<Party>('party', 'Union / party', (r) => r.party), text<Party>('product', 'Product', (r) => `${r.product} (${r.unit})`),
            col<Party>('ob', 'Opening', (r) => r.opening), col<Party>('in', 'Received', (r) => r.received), col<Party>('out', 'Disposed', (r) => r.disposed), col<Party>('cb', 'Closing', (r) => r.closing),
            col<Party>('fat', 'Fat KG', (r) => r.closing_fat_kg), col<Party>('snf', 'SNF KG', (r) => r.closing_snf_kg),
          ]} />
      )}
    </>
  );
}
