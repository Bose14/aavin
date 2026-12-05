import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { Page, PageHeader } from '../../components/PageLayout';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { StatCard } from '../../components/StatCard';

interface Figures { cans: number; litres: number; kg_fat: number; kg_snf: number; avg_fat: number; avg_snf: number }
interface Row { bmc_id: number | null; bmc_code: string; code: string; bmc_name: string; morning: Figures; evening: Figures; all: Figures }
interface BmcOption { id: string; name: string; bmc_code?: string | null; code_no?: number | null }
interface SyncResult { fetched: number; inserted: number; updated: number; unchanged: number; removed: number; unmatched: Array<{ code: string; name: string }> }

const nf = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 0 });
const lt = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (kg: number, litres: number) => (litres > 0 ? ((kg / litres) * 100).toFixed(2) : '0.00');
const SHIFTS = [['morning', 'Morning', 'green'], ['evening', 'Evening', 'amber'], ['all', 'All', 'grey']] as const;
const head = (label: string, tone: 'green' | 'amber' | 'grey', col: string) => <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}><StatusBadge tone={tone}>{label}</StatusBadge>{col}</span>;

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

  // Totals at the foot: cans, litres and kilograms add up; the average fat / SNF is recalculated from the kilograms (litre-weighted).
  const total = (w: 'morning' | 'evening' | 'all') => rows.reduce((t, r) => ({
    cans: t.cans + r[w].cans, litres: t.litres + r[w].litres, kg_fat: t.kg_fat + r[w].kg_fat, kg_snf: t.kg_snf + r[w].kg_snf,
  }), { cans: 0, litres: 0, kg_fat: 0, kg_snf: 0 });
  const columns: DataColumn<Row>[] = useMemo(() => [
    { key: 'sno', header: 'S No.', render: (r) => rows.indexOf(r) + 1 },
    { key: 'bmc', header: 'BMC', sortValue: (r) => r.bmc_name, searchValue: (r) => `${r.bmc_name} ${r.code} ${r.bmc_code}`, render: (r) => `${r.bmc_name} (${r.code})`, footerCell: <strong>Net Total</strong> },
    ...SHIFTS.flatMap(([w, label, tone]) => {
      const t = total(w);
      return [
        { key: `${w}c`, header: head(label, tone, 'Cans'), align: 'right' as const, sortValue: (r: Row) => r[w].cans, render: (r: Row) => nf(r[w].cans), footerCell: <strong>{nf(t.cans)}</strong> },
        { key: `${w}l`, header: head(label, tone, 'Litres'), align: 'right' as const, sortValue: (r: Row) => r[w].litres, render: (r: Row) => (w === 'all' ? <strong>{lt(r[w].litres)}</strong> : lt(r[w].litres)), footerCell: <strong>{lt(t.litres)}</strong> },
        { key: `${w}f`, header: head(label, tone, 'Fat %'), align: 'right' as const, sortValue: (r: Row) => r[w].avg_fat, render: (r: Row) => r[w].avg_fat.toFixed(2), footerCell: <strong>{pct(t.kg_fat, t.litres)}</strong> },
        { key: `${w}s`, header: head(label, tone, 'SNF %'), align: 'right' as const, sortValue: (r: Row) => r[w].avg_snf, render: (r: Row) => r[w].avg_snf.toFixed(2), footerCell: <strong>{pct(t.kg_snf, t.litres)}</strong> },
      ];
    }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [rows]);

  return (
    <Page>
      <PageHeader title="BMC Abstract Report" subtitle="Milk collected by each BMC on the day: cans, litres, fat % and SNF % for the morning, the evening and the day. Average fat and SNF are weighted by litres." />
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {isAdmin && portal?.allowed && !portal.configured && <ErrorBanner message="The portal login is not configured on the server yet (PORTAL_EMAIL and PORTAL_PASSWORD)." />}
      {result && (
        <>
          <div className="stats-grid">
            <StatCard label="Fetched from portal" value={String(result.fetched)} sub="Society lines" />
            <StatCard label="New" value={String(result.inserted)} valueTone={result.inserted ? 'positive' : undefined} />
            <StatCard label="Corrected" value={String(result.updated)} sub="Portal figure changed" valueTone={result.updated ? 'warning' : undefined} />
            <StatCard label="Unchanged" value={String(result.unchanged)} sub="Nothing written" />
            {result.removed > 0 && <StatCard label="Removed" value={String(result.removed)} sub="No longer on the portal" valueTone="warning" />}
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
        singleLine
        loading={loading}
        searchable={false}
        pageSize={50}
        showTotalsRow
        emptyMessage="No records found for selected date."
        filters={[
          { key: 'union', label: 'Select Union', type: 'select', value: 'u', onChange: () => undefined, options: [{ value: 'u', label: union || profile?.dairy_units?.name || '' }], disabled: true },
          ...(isAdmin ? [{
            key: 'bmc', label: 'Select BMC', type: 'select' as const, value: bmcId, onChange: setBmcId,
            options: [{ value: '', label: '-- All --' }, ...bmcs.filter((b) => b.code_no != null).map((b) => ({ value: String(b.id), label: `${b.name} (${b.bmc_code})` }))],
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
