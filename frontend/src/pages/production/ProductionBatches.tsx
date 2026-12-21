import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import ProductionFlowDialog from '../../components/ProductionFlowDialog';

interface B { id: number; chart_id: number | string; batch_no: string; chart_no: string; product_name: string; batch_litres: number; status: string; started_at: string | null; out_l: number | null }

const columns: DataColumn<B>[] = [
  { key: 'batch', header: 'Batch', render: (r) => r.batch_no, sortValue: (r) => r.batch_no, searchValue: (r) => `${r.batch_no} ${r.chart_no} ${r.product_name}` },
  { key: 'chart', header: 'Chart', render: (r) => r.chart_no },
  { key: 'product', header: 'Product', render: (r) => r.product_name, sortValue: (r) => r.product_name },
  { key: 'started', header: 'Started', render: (r) => (r.started_at ? formatDateDDMMYYYY(r.started_at.slice(0, 10)) : '-'), sortValue: (r) => r.started_at ?? '' },
  { key: 'planned', header: 'Planned (Lit)', align: 'right', render: (r) => Number(r.batch_litres).toLocaleString('en-IN'), sortValue: (r) => Number(r.batch_litres) },
  { key: 'out', header: 'Produced (Lit)', align: 'right', render: (r) => (r.out_l != null ? Math.round(r.out_l).toLocaleString('en-IN') : '-'), sortValue: (r) => r.out_l ?? 0 },
  { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={r.status === 'confirmed' ? 'green' : 'amber'}>{r.status}</StatusBadge>, sortValue: (r) => r.status },
];

/** Step 5: every production batch. */
export default function ProductionBatches() {
  const [rows, setRows] = useState<B[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [active, setActive] = useState<B | null>(null);
  const load = useCallback(async () => {
    try { setRows((await api.get<B[]>('/mfg/batches')).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the batches.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <Page>
      <PageHeader title="Production Batches" subtitle="Start a batch from an issued preparation chart." />
      {error && <ErrorBanner message={error} />}
      <DataTable
        loading={loading}
        rows={rows}
        columns={columns}
        getRowKey={(r) => String(r.id)}
        onRowClick={(r) => setActive(r)}
        searchPlaceholder="Search batch, chart or product"
        emptyMessage="No batches yet."
      />
      {active != null && (
        <ProductionFlowDialog
          chartId={Number(active.chart_id)}
          batchId={active.id}
          startStep="batch"
          onClose={() => { setActive(null); void load(); }}
          onChanged={() => void load()}
        />
      )}
    </Page>
  );
}
