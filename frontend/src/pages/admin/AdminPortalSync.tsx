import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { Page, PageHeader } from '../../components/PageLayout';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { StatCard } from '../../components/StatCard';

interface Collection {
  id: number; bmc_code: string; bmc_id: number | null; bmc_name: string; collection_date: string;
  morning_cans: number | null; morning_litres: number | null; evening_cans: number | null; evening_litres: number | null;
}
interface SyncResult { run_id: number; fetched: number; inserted: number; updated: number; unchanged: number; skipped: number; unmatched: Array<{ code: string; name: string }> }
interface Run {
  id: number; range_from: string; range_to: string; status: 'running' | 'ok' | 'failed'; fetched: number; inserted: number; updated: number;
  unchanged: number; error: string | null; started_by_name: string | null; started_at: string;
}

const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const fmt = (v: number | null) => (v == null ? '' : v.toLocaleString('en-IN', { maximumFractionDigits: 2 }));
const total = (c: Collection) => (c.morning_litres ?? 0) + (c.evening_litres ?? 0);
const input = { height: 32, padding: '2px 6px', fontSize: '0.85rem', borderRadius: 4, border: '1px solid #cbd5e1' };

export default function AdminPortalSync() {
  const today = getLocalTodayIso();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<Collection[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [status, setStatus] = useState<{ configured: boolean; allowed: boolean } | null>(null);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, r] = await Promise.all([
        api.get<Collection[]>('/portal-sync/milk', { params: { from, to } }),
        api.get<Run[]>('/portal-sync/runs'),
      ]);
      setRows(c.data);
      setRuns(r.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the portal data.'));
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => { api.get<{ configured: boolean; allowed: boolean }>('/portal-sync/status').then((r) => setStatus(r.data)).catch(() => undefined); }, []);
  useEffect(() => { void load(); }, [load]);

  const sync = async () => {
    setSyncing(true);
    setError('');
    setResult(null);
    try {
      const r = await api.post<SyncResult>('/portal-sync/milk', { from, to }, { timeout: 180_000 });
      setResult(r.data);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'The sync did not complete.'));
      await load();
    } finally {
      setSyncing(false);
    }
  };

  const columns: DataColumn<Collection>[] = [
    { key: 'date', header: 'Date', sortValue: (c) => c.collection_date, render: (c) => ddmmyyyy(c.collection_date) },
    { key: 'bmc', header: 'BMC', sortValue: (c) => c.bmc_name, searchValue: (c) => `${c.bmc_name} ${c.bmc_code}`, render: (c) => <>{c.bmc_name}{c.bmc_id == null && <span style={{ color: 'var(--danger)' }}> (not matched)</span>}</> },
    { key: 'code', header: 'Portal code', render: (c) => c.bmc_code },
    { key: 'mc', header: 'Morning cans', align: 'right', render: (c) => fmt(c.morning_cans) },
    { key: 'ml', header: 'Morning litres', align: 'right', sortValue: (c) => c.morning_litres ?? 0, render: (c) => fmt(c.morning_litres) },
    { key: 'ec', header: 'Evening cans', align: 'right', render: (c) => fmt(c.evening_cans) },
    { key: 'el', header: 'Evening litres', align: 'right', sortValue: (c) => c.evening_litres ?? 0, render: (c) => fmt(c.evening_litres) },
    { key: 'tot', header: 'Total litres', align: 'right', sortValue: total, render: (c) => <strong>{fmt(total(c))}</strong> },
  ];
  const litres = rows.reduce((t, c) => t + total(c), 0);

  return (
    <Page>
      <PageHeader title="Portal Milk Sync" subtitle="Milk collected by each BMC (morning and evening) as recorded on the portal. Syncing only adds new rows and updates the ones that changed; nothing is written twice." />
      {status && !status.allowed && <ErrorBanner message="Portal sync is not set up for this dairy unit." />}
      {status && status.allowed && !status.configured && <ErrorBanner message="The portal login is not configured on the server yet (PORTAL_EMAIL and PORTAL_PASSWORD)." />}
      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', margin: '12px 0' }}>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>From
          <input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} style={input} />
        </label>
        <label style={{ display: 'grid', gap: 2, fontSize: '0.75rem', color: 'var(--text-muted)' }}>To
          <input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} style={input} />
        </label>
        <button type="button" className="btn-primary" style={{ width: 'auto', padding: '6px 18px' }} disabled={syncing || !status?.allowed || !status?.configured} onClick={() => void sync()}>
          {syncing ? 'Syncing…' : 'Sync milk entry'}
        </button>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {result && (
        <>
          <div className="stats-grid">
            <StatCard label="Fetched from portal" value={String(result.fetched)} sub="BMC-day rows" />
            <StatCard label="New" value={String(result.inserted)} valueTone={result.inserted ? 'positive' : undefined} />
            <StatCard label="Corrected" value={String(result.updated)} sub="Portal figure changed" valueTone={result.updated ? 'warning' : undefined} />
            <StatCard label="Unchanged" value={String(result.unchanged)} sub="Nothing written" />
          </div>
          {result.unmatched.length > 0 && (
            <ErrorBanner message={`${result.unmatched.length} portal BMC(s) are not matched to a BMC here: ${result.unmatched.map((u) => `${u.name} (${u.code})`).join(', ')}`} />
          )}
          {result.skipped > 0 && <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{result.skipped} row(s) from the portal had no BMC code or date and were skipped.</p>}
        </>
      )}
      <div className="stats-grid">
        <StatCard label="Total litres in this range" value={`${litres.toLocaleString('en-IN', { maximumFractionDigits: 0 })} L`} sub={`${rows.length} rows from the portal`} />
      </div>
      <DataTable<Collection> rows={rows} columns={columns} getRowKey={(c) => String(c.id)} loading={loading} pageSize={50} searchPlaceholder="Search BMC…" emptyMessage="No portal data for this range yet. Press Sync milk entry." />
      <h3 style={{ margin: '20px 0 8px', fontSize: '0.95rem' }}>Recent syncs</h3>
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
    </Page>
  );
}
