import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import type { BadgeTone } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import ProductionFlowDialog from '../../components/ProductionFlowDialog';
import type { FlowRequest } from '../../components/ProductionFlowDialog';

type Request = FlowRequest;

const TONE: Record<Request['status'], BadgeTone> = { requested: 'amber', acknowledged: 'green', cancelled: 'grey', closed: 'indigo' };

/** Step 1: the production team's request for a quantity of a milk product, acknowledged by the team. */
export default function ProductionRequests() {
  const [rows, setRows] = useState<Request[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // null = closed, 'new' = a new request, otherwise the request being carried through the steps
  const [flow, setFlow] = useState<Request | 'new' | null>(null);

  const load = useCallback(async () => {
    try {
      setRows((await api.get<Request[]>('/mfg/requests')).data);
      setError('');
    } catch (err) { setError(getApiErrorMessage(err, 'Could not load the requests.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (id: number, action: 'acknowledge' | 'cancel') => {
    setError('');
    try { await api.post(`/mfg/requests/${id}/${action}`); await load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not update the request.')); }
  };

  const columns: DataColumn<Request>[] = [
    { key: 'no', header: 'Request', render: (r) => r.request_no, sortValue: (r) => r.request_no, searchValue: (r) => `${r.request_no} ${r.product_name} ${r.team}` },
    { key: 'date', header: 'Date', render: (r) => formatDateDDMMYYYY(r.request_date), sortValue: (r) => r.request_date },
    { key: 'product', header: 'Product', render: (r) => r.product_name, sortValue: (r) => r.product_name },
    { key: 'qty', header: 'Quantity (Lit)', align: 'right', render: (r) => Number(r.qty_requested).toLocaleString('en-IN'), sortValue: (r) => Number(r.qty_requested) },
    { key: 'team', header: 'Team', render: (r) => r.team, sortValue: (r) => r.team },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={TONE[r.status]}>{r.status}</StatusBadge>, sortValue: (r) => r.status },
    {
      key: 'actions', header: '', render: (r) => (
        <span style={{ whiteSpace: 'nowrap' }}>
          {r.status !== 'cancelled' && <button className="btn btn-primary" onClick={() => setFlow(r)}>Open</button>}{' '}
          {r.status === 'requested' && <button className="btn btn-secondary" onClick={() => void act(r.id, 'acknowledge')}>Acknowledge</button>}{' '}
          {(r.status === 'requested' || (r.status === 'acknowledged' && !r.chart_id)) && <button className="btn btn-secondary" onClick={() => void act(r.id, 'cancel')}>Cancel</button>}
        </span>
      ),
    },
  ];
  return (
    <Page>
      <PageHeader title="Production Requests" subtitle="The quantity the production team asks for. Open a request to carry it through the chart, issue, batch, lab test and posting in one window.">
        <button className="btn btn-primary" onClick={() => setFlow('new')}>+ New request</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <DataTable
        loading={loading}
        rows={rows}
        columns={columns}
        getRowKey={(r) => String(r.id)}
        searchPlaceholder="Search request, product or team"
        emptyMessage="No requests yet."
      />
      {flow != null && (
        <ProductionFlowDialog
          request={flow === 'new' ? null : flow}
          onClose={() => { setFlow(null); void load(); }}
          onChanged={() => void load()}
        />
      )}
    </Page>
  );
}
