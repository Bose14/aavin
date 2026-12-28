import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY, formatNumber } from '../lib/format';
import { DataTable } from './DataTable';
import type { DataColumn } from './DataTable';
import { StatusBadge } from './UiPrimitives';
import { PageLoader } from './LoadingSpinner';

interface Run { id: number; status: string; range_from: string; range_to: string; fetched: number; inserted: number; updated: number; error: string | null; started_at: string }
interface Agent { id: number; name: string; online: boolean; last_seen_at: string | null; agent_version: string | null; agent_host: string | null; pending_files: number | null }
interface Team { code: string; name: string; active: boolean }
interface Data { runs: Run[]; agents: Agent[]; teams: Team[] }

const RUNS: DataColumn<Run>[] = [
  { key: 'at', header: 'Started', render: (r) => formatDateTimeDDMMYYYY(r.started_at) },
  { key: 'range', header: 'Dates', render: (r) => `${formatDateDDMMYYYY(r.range_from)} – ${formatDateDDMMYYYY(r.range_to)}` },
  { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={r.status === 'ok' ? 'green' : 'amber'}>{r.status}</StatusBadge> },
  { key: 'rows', header: 'Fetched / new / changed', align: 'right', render: (r) => `${formatNumber(r.fetched)} / ${formatNumber(r.inserted)} / ${formatNumber(r.updated)}` },
  { key: 'error', header: 'Error', render: (r) => r.error ?? '' },
];
const AGENTS: DataColumn<Agent>[] = [
  { key: 'name', header: 'Plant agent', render: (r) => r.name },
  { key: 'on', header: 'Status', render: (r) => <StatusBadge tone={r.online ? 'green' : 'amber'}>{r.online ? 'online' : 'offline'}</StatusBadge> },
  { key: 'seen', header: 'Last seen', render: (r) => (r.last_seen_at ? formatDateTimeDDMMYYYY(r.last_seen_at) : 'never') },
  { key: 'ver', header: 'Version / PC', render: (r) => [r.agent_version, r.agent_host].filter(Boolean).join(' · ') },
  { key: 'pending', header: 'Files waiting', align: 'right', render: (r) => formatNumber(r.pending_files ?? 0) },
];

/** Portal syncs, plant agents and team switches of one dairy, without opening it. */
export default function DairyDiagnostics({ dairy, onClose }: { dairy: { id: string; name: string; alerts: Array<{ text: string }>; readiness: { missing: string[] } }; onClose: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get<Data>(`/super/dairies/${dairy.id}/diagnostics`)
      .then((r) => setData(r.data))
      .catch((err) => setError(getApiErrorMessage(err, 'Could not load the diagnostics.')));
  }, [dairy.id]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card" style={{ maxWidth: 900, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
        <h3 className="modal-title">Diagnostics — {dairy.name}</h3>
        {error && <div className="alert alert-error">{error}</div>}
        {dairy.alerts.length > 0 && <ul>{dairy.alerts.map((a) => <li key={a.text}>{a.text}</li>)}</ul>}
        {dairy.readiness.missing.length > 0 && <p><strong>Still to set up:</strong> {dairy.readiness.missing.join(', ')}</p>}
        {!data && !error && <PageLoader />}
        {data && (
          <>
            <h4>Last portal syncs</h4>
            <DataTable rows={data.runs} columns={RUNS} getRowKey={(r) => String(r.id)} searchable={false} paginate={false} dense emptyMessage="This dairy has never synced." />
            <h4>Plant agents</h4>
            <DataTable rows={data.agents} columns={AGENTS} getRowKey={(r) => String(r.id)} searchable={false} paginate={false} dense emptyMessage="No plant agent." />
            <h4>Teams</h4>
            <p style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {data.teams.map((t) => <StatusBadge key={t.code} tone={t.active ? 'green' : 'amber'}>{t.name}: {t.active ? 'on' : 'off'}</StatusBadge>)}
            </p>
          </>
        )}
        <div className="modal-actions"><button type="button" className="btn-secondary" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}
