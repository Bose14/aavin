import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { triggerBlobDownload, formatNumber as n } from '../lib/format';
import { ErrorBanner } from './UiPrimitives';
import { DataTable } from './DataTable';
import type { DataColumn } from './DataTable';

interface Capacity { month: string; product: string; unit: string; per_day: number; days: number; capacity: number; actual: number; used_pct: number }
interface Party { party: string; product: string; unit: string; opening: number; received: number; disposed: number; closing: number; closing_fat_kg: number; closing_snf_kg: number }
export type CapacityAuditKind = 'capacity' | 'parties';
interface Data { capacity: Capacity[]; parties: Party[] }

function col<T>(key: string, header: string, get: (r: T) => number | null, dp = 2): DataColumn<T> {
  return { key, header, align: 'right', render: (r) => { const v = get(r); return v === null ? '-' : n(v, dp); } };
}
const text = <T,>(key: string, header: string, get: (r: T) => string): DataColumn<T> => ({ key, header, render: get });
/** Capacity use and other unions' stock for a financial year. */
export function CapacityAuditView({ year, kind }: { year: number; kind: CapacityAuditKind }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setData(null); setError('');
    api.get<Data>('/mfg/audit/capacity', { params: { year } })
      .then((r) => { if (live) setData(r.data); })
      .catch((err) => { if (live) setError(getApiErrorMessage(err, 'Could not load the report.')); });
    return () => { live = false; };
  }, [year]);
  const download = async () => {
    setError('');
    try { await triggerBlobDownload('/mfg/audit/capacity/xlsx', { year: String(year) }, `Capacity_register_${year}-${String(year + 1).slice(2)}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); }
  };
  const common = { searchable: false, paginate: false, dense: true, loading: !data && !error } as const;

  return (
    <>
      {error && <ErrorBanner message={error} />}
      <div><button type="button" className="btn" disabled={!data} onClick={() => void download()}>Download Excel (capacity, other unions)</button></div>
      {kind === 'capacity' && (
        <DataTable<Capacity> {...common} rows={data?.capacity ?? []} getRowKey={(r) => `${r.month}-${r.product}`} emptyMessage="Enter the capacity of each product on the Products page."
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
