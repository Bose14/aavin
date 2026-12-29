import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { ddmmyyyy, getLocalTodayIso, triggerBlobDownload, formatNumber as n } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { ProcessAuditView } from '../../components/ProcessAuditView';
import type { ProcessAuditKind } from '../../components/ProcessAuditView';
import { PeriodStatementView } from '../../components/PeriodStatementView';

interface Milk { l: number; kg_fat: number; kg_snf: number }
interface Receipt extends Milk { month: string; source: string; kg: number }
interface LossSide { qty: number; kg_fat: number; kg_snf: number }
interface Loss { code: number | null; name: string; loads: number; sent: LossSide; received: LossSide; difference: LossSide; pct: { qty: number | null; kg_fat: number | null; kg_snf: number | null } }
interface Separation { month: string; milk: Milk; cream: Milk; skim: Milk; fat_in_skim_pct: number }
interface Despatch { loads: number; sent: Milk; acked_loads: number; received: Milk; difference: Milk; pending_loads: number; rejected_loads: number }
interface DespatchRow extends Despatch { month: string; destination: string; product: string }
interface Audit {
  from: string; to: string;
  receipts: { rows: Receipt[]; total: Milk & { kg: number } };
  bmc_loss: { rows: Loss[]; total: Loss };
  separation: { rows: Separation[]; total: Omit<Separation, 'month'> };
  despatch: { rows: DespatchRow[]; total: Despatch };
}

const VIEWS = [['receipts', 'Milk receipt abstract'], ['bmc_loss', 'BMC-wise receipt and loss'], ['separation', 'Milk to cream'], ['despatch', 'Despatch and acknowledgement'], ['statement', 'Receipt and disposal statement'], ['loss', 'Process loss'], ['capacity', 'Capacity use'], ['parties', 'Other union stock']] as const;
const PROCESS_VIEWS: readonly string[] = ['loss', 'capacity', 'parties'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
/** The financial year (April to March) today falls in, by the year it starts. */
const currentYear = () => { const t = getLocalTodayIso(); return Number(t.slice(0, 4)) - (Number(t.slice(5, 7)) < 4 ? 1 : 0); };

/** A numeric column with its total in the footer. */
function num<T, S>(key: string, header: string, total: S | undefined, get: (r: T | S) => number, dp = 2): DataColumn<T> {
  return { key, header, align: 'right', render: (r) => n(get(r), dp), footerCell: total ? <strong>{n(get(total), dp)}</strong> : undefined };
}

/** Year-end audit abstracts, month by month, from the recorded entries. */
export default function AuditReports() {
  const [year, setYear] = useState(currentYear());
  const [view, setView] = useState<typeof VIEWS[number][0]>('receipts');
  const [data, setData] = useState<Audit | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setData(null); setError('');
    api.get<Audit>('/mfg/audit', { params: { year } })
      .then((r) => { if (live) setData(r.data); })
      .catch((err) => { if (live) setError(getApiErrorMessage(err, 'Could not load the audit reports.')); });
    return () => { live = false; };
  }, [year]);
  const download = async () => {
    setBusy(true); setError('');
    try { await triggerBlobDownload('/mfg/audit/xlsx', { year: String(year) }, `Audit_${year}-${String(year + 1).slice(2)}.xlsx`); } catch (err) { setError(getApiErrorMessage(err, 'Could not download the file.')); } finally { setBusy(false); }
  };

  const rt = data?.receipts.total;
  const receiptColumns: DataColumn<Receipt>[] = [
    { key: 'month', header: 'Month', render: (r) => monthLabel(r.month), footerCell: <strong>Total</strong> },
    { key: 'source', header: 'BMC', render: (r) => r.source },
    num<Receipt, Milk & { kg: number }>('l', 'Lit', rt, (r) => r.l), num<Receipt, Milk & { kg: number }>('kg', 'KG', rt, (r) => r.kg),
    num<Receipt, Milk & { kg: number }>('fat', 'Fat KG', rt, (r) => r.kg_fat), num<Receipt, Milk & { kg: number }>('snf', 'SNF KG', rt, (r) => r.kg_snf),
  ];
  const lt = data?.bmc_loss.total;
  const sides = (key: 'sent' | 'received' | 'difference') => [
    num<Loss, Loss>(`${key}-l`, 'Lit', lt, (r) => r[key].qty), num<Loss, Loss>(`${key}-fat`, 'Fat KG', lt, (r) => r[key].kg_fat), num<Loss, Loss>(`${key}-snf`, 'SNF KG', lt, (r) => r[key].kg_snf),
  ];
  const percent = (key: 'qty' | 'kg_fat' | 'kg_snf', header: string): DataColumn<Loss> => ({
    key: `pct-${key}`, header, align: 'right', render: (r) => (r.pct[key] == null ? '' : n(r.pct[key]!, 2)),
    footerCell: lt?.pct[key] != null ? <strong>{n(lt.pct[key]!, 2)}</strong> : undefined,
  });
  const lossColumns: DataColumn<Loss>[] = [
    { key: 'code', header: 'Code', render: (r) => r.code ?? '', footerCell: <strong>Total</strong> },
    { key: 'name', header: 'BMC / CC', render: (r) => r.name },
    num<Loss, Loss>('loads', 'Loads', lt, (r) => r.loads, 0),
    ...sides('sent'), ...sides('received'), ...sides('difference'),
    percent('qty', 'Qty'), percent('kg_fat', 'Fat'), percent('kg_snf', 'SNF'),
  ];
  type Sep = Omit<Separation, 'month'>;
  const st = data?.separation.total;
  const part = (p: 'milk' | 'cream' | 'skim') => [
    num<Separation, Sep>(`${p}-l`, 'Lit', st, (r) => r[p].l), num<Separation, Sep>(`${p}-fat`, 'Fat KG', st, (r) => r[p].kg_fat), num<Separation, Sep>(`${p}-snf`, 'SNF KG', st, (r) => r[p].kg_snf),
  ];
  const separationColumns: DataColumn<Separation>[] = [
    { key: 'month', header: 'Month', render: (r) => monthLabel(r.month), footerCell: <strong>Total</strong> },
    ...part('milk'), ...part('cream'), ...part('skim'),
    num<Separation, Sep>('left', 'Fat left in skim %', st, (r) => r.fat_in_skim_pct),
  ];
  const dt = data?.despatch.total;
  const d = (key: string, header: string, get: (r: Despatch) => number, dp = 2) => num<DespatchRow, Despatch>(key, header, dt, get, dp);
  const despatchColumns: DataColumn<DespatchRow>[] = [
    { key: 'month', header: 'Month', render: (r) => monthLabel(r.month), footerCell: <strong>Total</strong> },
    { key: 'destination', header: 'Destination', render: (r) => r.destination },
    { key: 'product', header: 'Product', render: (r) => r.product },
    d('loads', 'Loads', (r) => r.loads, 0), d('sl', 'Lit', (r) => r.sent.l), d('sf', 'Fat KG', (r) => r.sent.kg_fat), d('ss', 'SNF KG', (r) => r.sent.kg_snf),
    d('al', 'Loads', (r) => r.acked_loads, 0), d('rl', 'Lit', (r) => r.received.l), d('rf', 'Fat KG', (r) => r.received.kg_fat), d('rs', 'SNF KG', (r) => r.received.kg_snf),
    d('dl', 'Lit', (r) => r.difference.l), d('df', 'Fat KG', (r) => r.difference.kg_fat), d('ds', 'SNF KG', (r) => r.difference.kg_snf),
    d('pending', 'Pending', (r) => r.pending_loads, 0), d('rejected', 'Rejected', (r) => r.rejected_loads, 0),
  ];
  const common = { searchable: false, paginate: false, dense: true, showTotalsRow: true, loading: !data && !error, emptyMessage: 'No entries in this year.' } as const;
  const years = Array.from({ length: 5 }, (_, i) => currentYear() - i);

  return (
    <Page>
      <PageHeader title="Audit Reports" subtitle={data ? `Financial year ${year}-${String(year + 1).slice(2)}: ${ddmmyyyy(data.from)} to ${ddmmyyyy(data.to)}.` : 'Month by month abstracts of a financial year.'}>
        <select className="form-input" style={{ width: 'auto' }} value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Financial year">
          {years.map((y) => <option key={y} value={y}>{`${y}-${String(y + 1).slice(2)}`}</option>)}
        </select>
        <button className="btn btn-primary" disabled={busy || !data} onClick={() => void download()}>{busy ? 'Preparing...' : 'Download Excel'}</button>
      </PageHeader>
      {error && <ErrorBanner message={error} />}
      <div className="tab-bar">
        {VIEWS.map(([key, label]) => <button key={key} type="button" className={`tab${view === key ? ' active' : ''}`} onClick={() => setView(key)}>{label}</button>)}
      </div>
      {view === 'receipts' && <DataTable {...common} rows={data?.receipts.rows ?? []} columns={receiptColumns} getRowKey={(r) => `${r.month}-${r.source}`} />}
      {view === 'bmc_loss' && (
        <DataTable {...common} rows={data?.bmc_loss.rows ?? []} columns={lossColumns} getRowKey={(r) => `${r.code}-${r.name}`}
          headerGroups={[{ label: '', span: 3 }, { label: 'Sent (invoice)', span: 3 }, { label: 'Acknowledged', span: 3 }, { label: 'Difference', span: 3 }, { label: 'Difference %', span: 3 }]} />
      )}
      {view === 'separation' && (
        <DataTable {...common} rows={data?.separation.rows ?? []} columns={separationColumns} getRowKey={(r) => r.month}
          headerGroups={[{ label: '', span: 1 }, { label: 'Whole milk used', span: 3 }, { label: 'Cream', span: 3 }, { label: 'Skim milk', span: 3 }, { label: '', span: 1 }]} />
      )}
      {view === 'despatch' && (
        <DataTable {...common} rows={data?.despatch.rows ?? []} columns={despatchColumns} getRowKey={(r) => `${r.month}-${r.destination}-${r.product}`}
          headerGroups={[{ label: '', span: 3 }, { label: 'Sent', span: 4 }, { label: 'Acknowledged', span: 4 }, { label: 'Difference (acknowledged loads)', span: 3 }, { label: '', span: 2 }]} />
      )}
      {PROCESS_VIEWS.includes(view) && <ProcessAuditView year={year} kind={view as ProcessAuditKind} />}
      {view === 'statement' && data && <PeriodStatementView period={{ from: data.from, to: data.to }} />}
    </Page>
  );
}
