import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY, formatNumber as n } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import ProcessChartEditor from '../../components/ProcessChartEditor';

interface ChartRow { kind: 'process' | 'legacy'; id: number; no: string; entry_date: string; product_name: string; status: string; qty: number; uom: string; result_status: string; remarks: string | null }

/**
 * Process charts: one product is split into other products by the template set on the product (Whole Milk into Skim Milk and Cream,
 * Cream into Butter and Butter Milk, ...). Separations entered before this screen are listed for reference and are not changed.
 */
export default function MfgSeparation() {
  const [rows, setRows] = useState<ChartRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // null = closed, 'new' = a new chart, otherwise the saved chart being opened
  const [dialog, setDialog] = useState<'new' | number | null>(null);
  const load = useCallback(async () => {
    try { setRows((await api.get<ChartRow[]>('/mfg/process-charts')).data); setError(''); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the process charts.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const columns: DataColumn<ChartRow>[] = [
    { key: 'no', header: 'Chart', sortValue: (r) => r.no, searchValue: (r) => `${r.no} ${r.product_name}`, render: (r) => r.no },
    { key: 'date', header: 'Date', sortValue: (r) => r.entry_date, render: (r) => formatDateDDMMYYYY(r.entry_date) },
    { key: 'product', header: 'Product used', sortValue: (r) => r.product_name, render: (r) => r.product_name },
    { key: 'qty', header: 'Quantity', align: 'right', render: (r) => `${n(r.qty, 1)} ${r.uom}` },
    { key: 'check', header: 'Check', render: (r) => (r.kind === 'legacy' ? 'Old separation' : r.result_status === 'OK' ? <StatusBadge tone="green">OK</StatusBadge> : <StatusBadge tone="amber">Adjust</StatusBadge>) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={r.status === 'confirmed' ? 'green' : 'amber'}>{r.status}</StatusBadge> },
    { key: 'remarks', header: 'Remarks', render: (r) => r.remarks ?? '' },
  ];

  return (
    <Page>
      <PageHeader title="Separation" subtitle="One product is split into other products by its template (set on the product in Products). Whole Milk makes Skim Milk and Cream; Cream can make Butter and Butter Milk. Adding to stock takes the product out and adds what is obtained.">
        <button className="btn btn-primary" onClick={() => setDialog('new')}>+ New chart</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <DataTable
        loading={loading}
        rows={rows}
        columns={columns}
        getRowKey={(r) => `${r.kind}-${r.id}`}
        onRowClick={(r) => { if (r.kind === 'process') setDialog(r.id); }}
        searchPlaceholder="Search chart or product"
        emptyMessage="No process charts yet."
      />
      {dialog != null && <ProcessChartEditor chartId={dialog === 'new' ? null : dialog} onClose={() => setDialog(null)} onSaved={() => void load()} />}
    </Page>
  );
}
