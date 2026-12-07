import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import type { BadgeTone } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import PrepChartEditor from './PrepChartEditor';
import ProductionBatch from './ProductionBatch';

interface Chart {
  id: number; chart_no: string; chart_date: string; product_name: string; batch_litres: number; whole_milk_litres: number | null;
  status: string; status_ok: 'OK' | 'ADJUST' | null;
}
export const CHART_TONE: Record<string, BadgeTone> = {
  draft: 'grey', submitted: 'amber', approved: 'green', issued: 'indigo', in_production: 'indigo', produced: 'green', closed: 'grey', cancelled: 'red',
};
const columns: DataColumn<Chart>[] = [
  { key: 'chart', header: 'Chart', render: (r) => r.chart_no, sortValue: (r) => r.chart_no, searchValue: (r) => `${r.chart_no} ${r.product_name}` },
  { key: 'date', header: 'Date', render: (r) => formatDateDDMMYYYY(r.chart_date), sortValue: (r) => r.chart_date },
  { key: 'product', header: 'Product', render: (r) => r.product_name, sortValue: (r) => r.product_name },
  { key: 'batch', header: 'Batch (Lit)', align: 'right', render: (r) => Number(r.batch_litres).toLocaleString('en-IN'), sortValue: (r) => Number(r.batch_litres) },
  { key: 'milk', header: 'Whole milk required (Lit)', align: 'right', render: (r) => <strong>{r.whole_milk_litres != null ? Math.round(r.whole_milk_litres).toLocaleString('en-IN') : '-'}</strong>, sortValue: (r) => r.whole_milk_litres ?? 0 },
  { key: 'result', header: 'Result', render: (r) => r.status_ok ?? '-' },
  { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={CHART_TONE[r.status] ?? 'grey'}>{r.status.replace('_', ' ')}</StatusBadge>, sortValue: (r) => r.status },
];

/** Step 3: every preparation chart with its status and the whole milk it needs. */
export default function PrepCharts() {
  const [rows, setRows] = useState<Chart[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeChartId, setActiveChartId] = useState<string | number | null>(null);
  const [activeBatchId, setActiveBatchId] = useState<number | null>(null);
  const load = useCallback(async () => {
    try { setRows((await api.get<Chart[]>('/mfg/charts')).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the charts.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <Page>
      <PageHeader title="Preparation Charts" subtitle="The planner's chart for each batch. Whole milk required is calculated; nothing is typed twice.">
        <button className="btn btn-primary" onClick={() => setActiveChartId('new')}>+ New chart</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <DataTable
        loading={loading}
        rows={rows}
        columns={columns}
        getRowKey={(r) => String(r.id)}
        onRowClick={(r) => setActiveChartId(r.id)}
        searchPlaceholder="Search chart or product"
        emptyMessage="No charts yet."
      />
      {activeChartId != null && (
        <PrepChartEditor
          chartId={activeChartId}
          onClose={() => { setActiveChartId(null); void load(); }}
          onSaved={() => void load()}
          onBatchStarted={(bid) => { setActiveChartId(null); setActiveBatchId(bid); void load(); }}
        />
      )}
      {activeBatchId != null && (
        <ProductionBatch
          batchId={activeBatchId}
          onClose={() => { setActiveBatchId(null); void load(); }}
          onSaved={() => void load()}
        />
      )}
    </Page>
  );
}
