import { useCallback, useEffect, useMemo, useState } from 'react';
import { cachedGet } from '../../lib/cachedGet';
import { queryClient } from '../../lib/queryClient';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { downloadTableAsPdf } from '../../lib/pdfExport';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { StatCard } from '../../components/StatCard';
import { Page, PageHeader } from '../../components/PageLayout';

interface ReceiptRow {
  sno: number | null;
  date: string;
  team: string;
  cc_code: number | null;
  name: string;
  capacity: number;
  ob: number;
  am: number;
  pm: number;
  total: number;
  to_send: number;
  cb: number;
  loaded: number;
  act_cb: number;
  diff: number;
  util: number;
  flag: '' | 'CB';
  portal_am?: number | null;
  portal_pm?: number | null;
}
interface SyncResult { run_id: number; fetched: number; inserted: number; updated: number; unchanged: number; skipped: number; unmatched: Array<{ code: string; name: string }> }
interface SyncRun {
  id: number; range_from: string; range_to: string; status: 'running' | 'ok' | 'failed'; inserted: number; updated: number; unchanged: number;
  error: string | null; started_by_name: string | null; started_at: string;
}
interface ReceiptDay { date: string; rows: ReceiptRow[]; total: ReceiptRow }

const MAX_VIEW_DAYS = 31;
const MAX_DOWNLOAD_DAYS = 366;
const spanDays = (from: string, to: string) =>
  from && to ? Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1 : 0;

const nf = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 0 });
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const HEAD = ['S.NO', 'Date', 'Team', 'CC Code', 'BMC', 'Capacity (Lts)', 'O/B', 'AM', 'PM', 'Total', 'To be sent', 'C/B (book)', 'Loaded Qty', 'ACT-CB', 'Diff', 'Cap. %', ''];


export default function AdminBmcReceipts() {
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(() => addDays(today, -6));
  const [to, setTo] = useState(today);
  const [days, setDays] = useState<ReceiptDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const [runs, setRuns] = useState<SyncRun[] | null>(null);
  const [portal, setPortal] = useState<{ configured: boolean; allowed: boolean } | null>(null);

  useEffect(() => { api.get<{ configured: boolean; allowed: boolean }>('/portal-sync/status').then((r) => setPortal(r.data)).catch(() => undefined); }, []);

  const span = spanDays(from, to);
  const invalid = !from || !to || from > to;
  const tooLongToView = !invalid && span > MAX_VIEW_DAYS;
  const tooLongToDownload = !invalid && span > MAX_DOWNLOAD_DAYS;

  const load = useCallback(async () => {
    if (invalid) return;
    if (tooLongToView) {
      setDays([]);
      setError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await cachedGet<{ days: ReceiptDay[] }>('/receipts/bmc', { from, to });
      setDays(res.data.days ?? []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
      setDays([]);
    } finally {
      setLoading(false);
    }
  }, [from, to, invalid, tooLongToView]);

  useEffect(() => { void load(); }, [load]);

  const sync = async () => {
    setSyncing(true);
    setError('');
    setSyncResult(null);
    try {
      const r = await api.post<SyncResult>('/portal-sync/milk', { from, to }, { timeout: 180_000 });
      setSyncResult(r.data);
      queryClient.removeQueries({ queryKey: ['api', '/receipts/bmc'] });
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'The sync did not complete.'));
    } finally {
      setSyncing(false);
    }
  };

  const showRuns = async () => {
    try { setRuns((await api.get<SyncRun[]>('/portal-sync/runs')).data); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the sync history.')); }
  };

  const download = async () => {
    setDownloading(true);
    setError('');
    try {
      await triggerBlobDownload('/receipts/bmc/xlsx', { from, to }, `BMC_Receipts_${from}_to_${to}.xlsx`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setDownloading(false);
    }
  };

  const input = { height: 32, padding: '2px 6px', fontSize: '0.85rem', borderRadius: 4, border: '1px solid #cbd5e1' };

  const downloadPdf = async () => {
    setDownloading(true);
    setError('');
    try {
      const receiptDays = !tooLongToView && days.length > 0
        ? days
        : ((await cachedGet<{ days: ReceiptDay[] }>('/receipts/bmc', { from, to })).data.days ?? []);
      const rows = receiptDays.flatMap((d) => [
        ...d.rows.map((r) => [
          r.sno ?? '',
          ddmmyyyy(d.date),
          r.team,
          r.cc_code ?? '',
          r.name,
          nf(r.capacity),
          nf(r.ob),
          nf(r.am),
          nf(r.pm),
          nf(r.total),
          nf(r.to_send),
          nf(r.cb),
          nf(r.loaded),
          nf(r.act_cb),
          nf(r.diff),
          `${r.util}%`,
          r.flag,
        ]),
        [
          '',
          `Total ${ddmmyyyy(d.date)}`,
          '',
          '',
          d.total.name || 'Total',
          nf(d.total.capacity),
          nf(d.total.ob),
          nf(d.total.am),
          nf(d.total.pm),
          nf(d.total.total),
          nf(d.total.to_send),
          nf(d.total.cb),
          nf(d.total.loaded),
          nf(d.total.act_cb),
          nf(d.total.diff),
          `${d.total.util}%`,
          d.total.flag,
        ],
      ]);
      downloadTableAsPdf({
        title: 'BMC Receipts & Dispatch Report',
        subtitle: `Period: ${ddmmyyyy(from)} to ${ddmmyyyy(to)}`,
        headers: HEAD,
        rows,
        filename: `BMC_Receipts_${from}_to_${to}.pdf`,
      });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not download the file.'));
    } finally {
      setDownloading(false);
    }
  };

  // One row per BMC per day (latest day first); the per-day TOTAL rows become the totals at the foot of the table.
  type FlatRow = ReceiptRow;
  const flat: FlatRow[] = useMemo(() => days.slice().reverse().flatMap((d) => d.rows), [days]);
  const sum = (k: 'am' | 'pm' | 'loaded' | 'portal_am' | 'portal_pm') => flat.reduce((t, r) => t + (r[k] ?? 0), 0);
  const portalCount = flat.filter((r) => r.portal_am != null || r.portal_pm != null).length;
  const differs = (app: number, portal: number | null | undefined) => portal != null && Math.round(portal) !== Math.round(app);
  const columns: DataColumn<FlatRow>[] = [
    { key: 'date', header: 'Date', sortValue: (r) => r.date, render: (r) => ddmmyyyy(r.date) },
    { key: 'team', header: 'Team', sortValue: (r) => r.team, searchValue: (r) => r.team, render: (r) => r.team },
    { key: 'cc', header: 'CC Code', sortValue: (r) => r.cc_code ?? 0, render: (r) => r.cc_code ?? '' },
    { key: 'name', header: 'BMC', sortValue: (r) => r.name, searchValue: (r) => r.name, render: (r) => r.name },
    { key: 'cap', header: 'Capacity (Lts)', align: 'right', sortValue: (r) => r.capacity, render: (r) => nf(r.capacity) },
    { key: 'ob', header: 'O/B', align: 'right', sortValue: (r) => r.ob, render: (r) => nf(r.ob) },
    { key: 'am', header: 'AM', align: 'right', sortValue: (r) => r.am, render: (r) => nf(r.am), footerCell: nf(sum('am')) },
    { key: 'pm', header: 'PM', align: 'right', sortValue: (r) => r.pm, render: (r) => nf(r.pm), footerCell: nf(sum('pm')) },
    { key: 'total', header: 'Total', align: 'right', sortValue: (r) => r.total, render: (r) => <strong>{nf(r.total)}</strong>, footerCell: nf(sum('am') + sum('pm')) },
    ...(portalCount > 0 ? [
      { key: 'pam', header: 'Portal AM', align: 'right' as const, sortValue: (r: FlatRow) => r.portal_am ?? -1, render: (r: FlatRow) => (r.portal_am == null ? '' : <span style={{ color: differs(r.am, r.portal_am) ? 'var(--danger)' : undefined }}>{nf(r.portal_am)}</span>), footerCell: nf(sum('portal_am')) },
      { key: 'ppm', header: 'Portal PM', align: 'right' as const, sortValue: (r: FlatRow) => r.portal_pm ?? -1, render: (r: FlatRow) => (r.portal_pm == null ? '' : <span style={{ color: differs(r.pm, r.portal_pm) ? 'var(--danger)' : undefined }}>{nf(r.portal_pm)}</span>), footerCell: nf(sum('portal_pm')) },
    ] : []),
    { key: 'send', header: 'To be sent', align: 'right', sortValue: (r) => r.to_send, render: (r) => nf(r.to_send) },
    { key: 'cb', header: 'C/B (book)', align: 'right', sortValue: (r) => r.cb, render: (r) => nf(r.cb) },
    { key: 'loaded', header: 'Loaded Qty', align: 'right', sortValue: (r) => r.loaded, render: (r) => nf(r.loaded), footerCell: nf(sum('loaded')) },
    { key: 'actcb', header: 'ACT-CB', align: 'right', sortValue: (r) => r.act_cb, render: (r) => nf(r.act_cb) },
    { key: 'diff', header: 'Diff', align: 'right', sortValue: (r) => r.diff, render: (r) => <span style={{ color: r.diff !== 0 ? 'var(--danger)' : undefined }}>{nf(r.diff)}</span> },
    { key: 'util', header: 'Cap. %', align: 'right', sortValue: (r) => r.util, render: (r) => r.util },
    { key: 'flag', header: '', render: (r) => <span style={{ color: 'var(--danger)', fontWeight: 700 }}>{r.flag}</span> },
  ];

  return (
    <Page>
      <PageHeader title="BMC Receipts" subtitle="Milk collected (AM / PM), what the tanker took and the balance left at each BMC, day by day. Sync milk entry brings in the portal's morning and evening figures to compare." />

      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', margin: '12px 0' }}>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          From
          <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} style={input} />
        </label>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          To
          <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} style={input} />
        </label>
        <button type="button" className="rp-pdf" onClick={download} disabled={invalid || downloading || tooLongToDownload}>
          {downloading ? 'Preparing…' : 'Download Excel'}
        </button>
        <button type="button" className="rp-pdf" onClick={() => void downloadPdf()} disabled={invalid || downloading || tooLongToDownload}>
          {downloading ? 'Preparing…' : 'Download PDF'}
        </button>
        {portal?.allowed && (
          <>
            <button type="button" className="btn-primary" style={{ width: 'auto', padding: '6px 16px' }} disabled={invalid || tooLongToView || syncing || !portal.configured} onClick={() => void sync()}
              title={portal.configured ? 'Fetch the milk collected from the portal for the dates above' : 'The portal login is not configured on the server yet'}>
              {syncing ? 'Syncing…' : 'Sync milk entry'}
            </button>
            <button type="button" className="rp-pdf" onClick={() => void showRuns()}>Sync history</button>
          </>
        )}
        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Downloads can cover up to a year. The table below shows up to 31 days.</span>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {invalid && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>The From date must be on or before the To date.</p>}
      {tooLongToDownload && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>Choose at most a year (366 days) at a time.</p>}
      {tooLongToView && !tooLongToDownload && <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>This range is longer than 31 days, so the table is not shown. Use Download Excel above.</p>}
      {loading && <PageLoader />}
      {!loading && !error && !invalid && !tooLongToView && days.length === 0 && <p style={{ color: 'var(--text-muted)' }}>No BMCs with a CC code to report.</p>}

      {syncResult && (
        <>
          <div className="stats-grid">
            <StatCard label="Fetched from portal" value={String(syncResult.fetched)} sub="BMC-day rows" />
            <StatCard label="New" value={String(syncResult.inserted)} valueTone={syncResult.inserted ? 'positive' : undefined} />
            <StatCard label="Corrected" value={String(syncResult.updated)} sub="Portal figure changed" valueTone={syncResult.updated ? 'warning' : undefined} />
            <StatCard label="Unchanged" value={String(syncResult.unchanged)} sub="Nothing written" />
          </div>
          {syncResult.unmatched.length > 0 && (
            <ErrorBanner message={`${syncResult.unmatched.length} portal BMC(s) are not matched to a BMC here: ${syncResult.unmatched.map((u) => `${u.name} (${u.code})`).join(', ')}`} />
          )}
        </>
      )}

      {!loading && !invalid && !tooLongToView && days.length > 0 && (
        <>
          <div className="stats-grid">
            <StatCard label="Collected AM (app)" value={`${nf(sum('am'))} L`} sub="Entered by BMCs" />
            <StatCard label="Collected PM (app)" value={`${nf(sum('pm'))} L`} sub="Entered by BMCs" />
            {portalCount > 0 && <StatCard label="Collected AM (portal)" value={`${nf(sum('portal_am'))} L`} sub={`${portalCount} BMC-days synced`} />}
            {portalCount > 0 && <StatCard label="Collected PM (portal)" value={`${nf(sum('portal_pm'))} L`} sub={`${portalCount} BMC-days synced`} />}
            <StatCard label="Loaded on tankers" value={`${nf(sum('loaded'))} L`} />
          </div>
          <DataTable<FlatRow>
            rows={flat}
            columns={columns}
            getRowKey={(r) => `${r.date}-${r.cc_code ?? r.name}`}
            getRowClassName={(r) => (r.flag === 'CB' ? 'row-warn' : '')}
            searchPlaceholder="Search BMC or team…"
            pageSize={50}
            showTotalsRow
            emptyMessage="No BMCs with a CC code to report."
          />
        </>
      )}

      {runs && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setRuns(null)}>
          <div className="modal-card" style={{ maxWidth: 800 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">Portal sync history</div>
            <div className="table-scroll-container">
              <table className="data-table">
                <thead><tr><th>When</th><th>By</th><th>Range</th><th>Result</th><th style={{ textAlign: 'right' }}>New</th><th style={{ textAlign: 'right' }}>Corrected</th><th style={{ textAlign: 'right' }}>Unchanged</th></tr></thead>
                <tbody>
                  {runs.length === 0 && <tr><td colSpan={7} style={{ color: 'var(--text-muted)' }}>No syncs yet.</td></tr>}
                  {runs.map((r) => (
                    <tr key={r.id}>
                      <td>{new Date(r.started_at).toLocaleString('en-IN')}</td>
                      <td>{r.started_by_name ?? ''}</td>
                      <td>{ddmmyyyy(r.range_from)}{r.range_to !== r.range_from ? ` to ${ddmmyyyy(r.range_to)}` : ''}</td>
                      <td>{r.status === 'ok' ? 'Done' : r.status === 'running' ? 'Running' : `Failed${r.error ? `: ${r.error}` : ''}`}</td>
                      <td style={{ textAlign: 'right' }}>{r.inserted}</td>
                      <td style={{ textAlign: 'right' }}>{r.updated}</td>
                      <td style={{ textAlign: 'right' }}>{r.unchanged}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="modal-actions"><button type="button" className="btn-secondary" onClick={() => setRuns(null)}>Close</button></div>
          </div>
        </div>
      )}
    </Page>
  );
}
