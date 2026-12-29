import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import type { BadgeTone } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import ProductionFlowDialog from '../../components/ProductionFlowDialog';
import type { FlowRequest } from '../../components/ProductionFlowDialog';

interface ChartRow { id: number; chart_no: string; chart_date: string; request_id: number | null; product_name: string; batch_litres: number; status: string }
interface Item {
  key: string; no: string; date: string; product: string; qty: number; team: string; stage: Stage;
  request: FlowRequest | null; chartId: number | null;
}
type Stage = 'request' | 'draft' | 'submitted' | 'approved' | 'issued' | 'in_production' | 'done' | 'cancelled';

/** Where each job is in the chain, what the next button says, and whether it is still open. */
const STAGE: Record<Stage, { label: string; next: string; tone: BadgeTone; open: boolean }> = {
  request: { label: 'Old request (no chart)', next: 'Prepare chart', tone: 'amber', open: true },
  draft: { label: 'Chart in draft', next: 'Continue chart', tone: 'grey', open: true },
  submitted: { label: 'Chart waiting approval', next: 'Approve and start', tone: 'amber', open: true },
  approved: { label: 'Chart approved', next: 'Issue and start', tone: 'green', open: true },
  issued: { label: 'Issued to production', next: 'Start batch', tone: 'indigo', open: true },
  in_production: { label: 'In production', next: 'Enter actuals and add to stock', tone: 'indigo', open: true },
  done: { label: 'Added to stock', next: 'View', tone: 'green', open: false },
  cancelled: { label: 'Cancelled', next: 'View', tone: 'grey', open: false },
};
const stageOfChart = (status: string): Stage => (status === 'produced' || status === 'closed' ? 'done' : status === 'cancelled' ? 'cancelled' : (status as Stage));

/**
 * The Production Chain: preparation chart, production batch and adding to stock for any milk product, as one list.
 * Every job shows where it is; its one button opens the single window that carries it to the next step.
 */
export default function ProductionChain() {
  const [requests, setRequests] = useState<Array<FlowRequest & { chart_status?: string | null }>>([]);
  const [charts, setCharts] = useState<ChartRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [show, setShow] = useState('all');
  // null = closed; 'new' = a new job; otherwise the job being carried on
  const [flow, setFlow] = useState<Item | 'new' | null>(null);
  const load = useCallback(async () => {
    try {
      const [r, c] = await Promise.all([api.get<Array<FlowRequest & { chart_status?: string | null }>>('/mfg/requests'), api.get<ChartRow[]>('/mfg/charts')]);
      setRequests(r.data); setCharts(c.data); setError('');
    } catch (err) { setError(getApiErrorMessage(err, 'Could not load the production list.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const items = useMemo<Item[]>(() => {
    const fromRequests = requests.map((r): Item => ({
      key: `r${r.id}`, no: r.request_no, date: r.request_date, product: r.product_name, qty: Number(r.qty_requested), team: r.team,
      stage: r.status === 'cancelled' ? 'cancelled' : r.chart_status ? stageOfChart(r.chart_status) : 'request', request: r, chartId: r.chart_id ?? null,
    }));
    const asked = new Set(requests.map((r) => Number(r.id)));
    // charts made without a request still belong in the list
    const alone = charts.filter((c) => c.request_id == null || !asked.has(Number(c.request_id))).map((c): Item => ({
      key: `c${c.id}`, no: c.chart_no, date: c.chart_date, product: c.product_name, qty: Number(c.batch_litres), team: '-', stage: stageOfChart(c.status), request: null, chartId: c.id,
    }));
    return [...fromRequests, ...alone].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.key.localeCompare(a.key)));
  }, [requests, charts]);
  const rows = show === 'all' ? items : show === 'done' ? items.filter((i) => i.stage === 'done') : show === 'cancelled' ? items.filter((i) => i.stage === 'cancelled') : items.filter((i) => STAGE[i.stage].open);

  const columns: DataColumn<Item>[] = [
    { key: 'no', header: 'Job', render: (r) => r.no, sortValue: (r) => r.no, searchValue: (r) => `${r.no} ${r.product} ${r.team}` },
    { key: 'date', header: 'Date', render: (r) => formatDateDDMMYYYY(r.date), sortValue: (r) => r.date },
    { key: 'product', header: 'Product', render: (r) => r.product, sortValue: (r) => r.product },
    { key: 'qty', header: 'Quantity (Lit)', align: 'right', render: (r) => r.qty.toLocaleString('en-IN'), sortValue: (r) => r.qty },
    { key: 'team', header: 'Team', render: (r) => r.team, sortValue: (r) => r.team },
    { key: 'stage', header: 'Where it is', render: (r) => <StatusBadge tone={STAGE[r.stage].tone}>{STAGE[r.stage].label}</StatusBadge>, sortValue: (r) => r.stage },
    { key: 'go', header: '', render: (r) => <button className={STAGE[r.stage].open ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'} onClick={() => setFlow(r)}>{STAGE[r.stage].next}</button> },
  ];

  return (
    <Page>
      <PageHeader title="Production Chain" subtitle="Preparation chart, then production batch and adding to stock, in one window. Each job shows where it is and its button takes it to the next step.">
        <button className="btn btn-primary" onClick={() => setFlow('new')}>+ New production</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <DataTable
        filters={[{ key: 'show', label: 'Show', type: 'select', value: show, onChange: setShow, options: [{ value: 'all', label: 'All' }, { value: 'open', label: 'In progress' }, { value: 'done', label: 'Added to stock' }, { value: 'cancelled', label: 'Cancelled' }] }]}
        onClearFilters={() => setShow('all')}
        filtersActive={show !== 'all'}
        loading={loading} rows={rows} columns={columns} getRowKey={(r) => r.key} searchPlaceholder="Search job, product or team" emptyMessage="Nothing in progress. Start with + New production." />
      {flow != null && (
        <ProductionFlowDialog
          request={flow === 'new' ? null : flow.request}
          chartId={flow === 'new' || flow.request ? undefined : flow.chartId}
          // a job in production or already in stock opens on step 2 (actuals, lab test, add to stock)
          startStep={flow !== 'new' && (flow.stage === 'in_production' || flow.stage === 'done') ? 'batch' : undefined}
          chartStatusHint={flow !== 'new' ? (flow.stage === 'in_production' ? 'in_production' : flow.stage === 'done' ? 'produced' : null) : null}
          onClose={() => { setFlow(null); void load(); }}
          onChanged={() => void load()}
        />
      )}
    </Page>
  );
}
