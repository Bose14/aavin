import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import { ErrorBanner } from '../../components/UiPrimitives';
import { Page, PageHeader } from '../../components/PageLayout';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { StatCard } from '../../components/StatCard';

interface Row {
  bmc_id: number | null; bmc_code: string; bmc_name: string;
  morning_cans: number; morning_litres: number; evening_cans: number; evening_litres: number; all_cans: number; all_litres: number;
}
interface BmcOption { id: string; name: string; bmc_code: string }
interface SyncResult { fetched: number; inserted: number; updated: number; unchanged: number; unmatched: Array<{ code: string; name: string }> }

const nf = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 0 });
const lt = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Milk collected per BMC on a day (cans and litres, morning / evening / all), as recorded on the portal. */
export default function BmcAbstractReport() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [date, setDate] = useState(getLocalTodayIso());
  const [bmcId, setBmcId] = useState('');
  const [bmcs, setBmcs] = useState<BmcOption[]>([]);
  const [union, setUnion] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [portal, setPortal] = useState<{ configured: boolean; allowed: boolean } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await api.get<{ union: string; rows: Row[] }>('/portal-sync/abstract', { params: { date, bmc_id: bmcId || undefined } });
      setRows(r.data.rows);
      setUnion(r.data.union);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the report.'));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [date, bmcId]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!isAdmin) return;
    api.get<BmcOption[]>('/bmcs').then((r) => setBmcs(r.data)).catch(() => undefined);
    api.get<{ configured: boolean; allowed: boolean }>('/portal-sync/status').then((r) => setPortal(r.data)).catch(() => undefined);
  }, [isAdmin]);

  const sync = async () => {
    setSyncing(true);
    setError('');
    setResult(null);
    try {
      const r = await api.post<SyncResult>('/portal-sync/milk', { from: date, to: date }, { timeout: 120_000 });
      setResult(r.data);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'The sync did not complete.'));
    } finally {
      setSyncing(false);
    }
  };

  const sum = (k: keyof Row) => rows.reduce((t, r) => t + Number(r[k] ?? 0), 0);
  const columns: DataColumn<Row>[] = useMemo(() => [
    { key: 'sno', header: 'S No.', render: (r) => rows.indexOf(r) + 1 },
    { key: 'bmc', header: 'BMC', sortValue: (r) => r.bmc_name, searchValue: (r) => `${r.bmc_name} ${r.bmc_code}`, render: (r) => r.bmc_name, footerCell: <strong>Net Total</strong> },
    { key: 'mc', header: 'Morning: Total Cans', align: 'right', sortValue: (r) => r.morning_cans, render: (r) => nf(r.morning_cans), footerCell: <strong>{nf(sum('morning_cans'))}</strong> },
    { key: 'ml', header: 'Morning: Total Litres', align: 'right', sortValue: (r) => r.morning_litres, render: (r) => lt(r.morning_litres), footerCell: <strong>{lt(sum('morning_litres'))}</strong> },
    { key: 'ec', header: 'Evening: Total Cans', align: 'right', sortValue: (r) => r.evening_cans, render: (r) => nf(r.evening_cans), footerCell: <strong>{nf(sum('evening_cans'))}</strong> },
    { key: 'el', header: 'Evening: Total Litres', align: 'right', sortValue: (r) => r.evening_litres, render: (r) => lt(r.evening_litres), footerCell: <strong>{lt(sum('evening_litres'))}</strong> },
    { key: 'ac', header: 'All: Total Cans', align: 'right', sortValue: (r) => r.all_cans, render: (r) => nf(r.all_cans), footerCell: <strong>{nf(sum('all_cans'))}</strong> },
    { key: 'al', header: 'All: Total Litres', align: 'right', sortValue: (r) => r.all_litres, render: (r) => <strong>{lt(r.all_litres)}</strong>, footerCell: <strong>{lt(sum('all_litres'))}</strong> },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [rows]);

  return (
    <Page>
      <PageHeader title="BMC Abstract Report" subtitle="Milk collected by each BMC on the day: cans and litres, morning, evening and total." />
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {isAdmin && portal?.allowed && !portal.configured && <ErrorBanner message="The portal login is not configured on the server yet (PORTAL_EMAIL and PORTAL_PASSWORD)." />}
      {result && (
        <>
          <div className="stats-grid">
            <StatCard label="Fetched from portal" value={String(result.fetched)} sub="BMC rows" />
            <StatCard label="New" value={String(result.inserted)} valueTone={result.inserted ? 'positive' : undefined} />
            <StatCard label="Corrected" value={String(result.updated)} sub="Portal figure changed" valueTone={result.updated ? 'warning' : undefined} />
            <StatCard label="Unchanged" value={String(result.unchanged)} sub="Nothing written" />
          </div>
          {result.unmatched.length > 0 && (
            <ErrorBanner message={`${result.unmatched.length} portal BMC(s) are not matched to a BMC here: ${result.unmatched.map((u) => `${u.name} (${u.code})`).join(', ')}`} />
          )}
        </>
      )}
      <DataTable<Row>
        rows={rows}
        columns={columns}
        getRowKey={(r) => r.bmc_code}
        loading={loading}
        searchable={false}
        pageSize={50}
        showTotalsRow
        emptyMessage="No records found for selected date."
        filters={[
          { key: 'union', label: 'Select Union', type: 'select', value: 'u', onChange: () => undefined, options: [{ value: 'u', label: union || profile?.dairy_units?.name || '' }], disabled: true },
          ...(isAdmin ? [{
            key: 'bmc', label: 'Select BMC', type: 'select' as const, value: bmcId, onChange: setBmcId,
            options: [{ value: '', label: '-- All --' }, ...bmcs.map((b) => ({ value: String(b.id), label: b.name }))],
          }] : []),
          { key: 'date', label: 'Select Date', type: 'date', value: date, max: getLocalTodayIso(), onChange: (v) => v && setDate(v) },
        ]}
        filterActions={isAdmin && portal?.allowed ? (
          <button type="button" className="btn-primary" style={{ width: 'auto', padding: '6px 16px' }} disabled={syncing || !portal.configured} onClick={() => void sync()}>
            {syncing ? 'Syncing…' : 'Sync milk entry'}
          </button>
        ) : undefined}
      />
    </Page>
  );
}
