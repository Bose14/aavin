import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateTimeDDMMYYYY, getLocalTodayIso, toCsv, triggerTextDownload } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';

interface AuditRow { id: number; entity_type: string; action: string; changes: Record<string, unknown>; actor_name: string | null; created_at: string; dairy_units: { name: string } | null }

const LABELS: Record<string, string> = { create: 'Dairy added', update: 'Dairy edited', pause: 'Paused', resume: 'Resumed', features: 'Modules changed', announcement: 'Announcement', portal: 'Portal code changed' };
const LOGIN_LABELS: Record<string, string> = { create: 'Login created', update: 'Login edited', activate: 'Login enabled', deactivate: 'Login disabled', change_team: 'Team changed', reset_password: 'Password reset', move_dairy: 'Moved to another dairy', grant_super_admin: 'Super admin granted', remove_super_admin: 'Super admin removed', sign_out: 'Signed out' };
const label = (r: AuditRow) => (r.entity_type === 'user' ? LOGIN_LABELS : LABELS)[r.action] ?? r.action;
const ACTIONS = Object.entries({ ...LOGIN_LABELS, ...LABELS, create: 'Added / created', update: 'Edited' });
const details = (r: AuditRow) => Object.entries(r.changes).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(', ');
const LIMIT = 1000;

export default function AdminSuperAudit() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [dairies, setDairies] = useState<Array<{ id: string; name: string }>>([]);
  const [filter, setFilter] = useState({ dairy: '', action: '', from: '', to: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { api.get<{ units: Array<{ id: string; name: string }> }>('/super/controls').then((r) => setDairies(r.data.units), () => undefined); }, []);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = Object.fromEntries(Object.entries(filter).filter(([, v]) => v));
      setRows((await api.get<AuditRow[]>('/super/audit', { params })).data);
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the log.'));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [filter]);
  useEffect(() => { void load(); }, [load]);

  const csv = () => triggerTextDownload(toCsv([
    ['Time', 'Dairy', 'Action', 'By', 'Details'],
    ...rows.map((r) => [formatDateTimeDDMMYYYY(r.created_at), r.dairy_units?.name ?? '', label(r), r.actor_name ?? '', details(r)]),
  ]), `super_admin_audit_${getLocalTodayIso()}.csv`, 'text/csv');

  const columns: DataColumn<AuditRow>[] = [
    { key: 'time', header: 'Time', sortValue: (r) => r.created_at, render: (r) => formatDateTimeDDMMYYYY(r.created_at) },
    { key: 'dairy', header: 'Dairy', searchValue: (r) => r.dairy_units?.name ?? '', render: (r) => r.dairy_units?.name ?? '—' },
    { key: 'action', header: 'Action', searchValue: label, render: label },
    { key: 'actor', header: 'By', render: (r) => r.actor_name ?? '—' },
    { key: 'changes', header: 'Details', render: (r) => details(r) || '—' },
  ];
  const set = (key: keyof typeof filter) => (e: { target: { value: string } }) => setFilter({ ...filter, [key]: e.target.value });

  return (
    <Page>
      <PageHeader title="Super Admin Audit Log" subtitle="Dairy changes, pauses, modules, announcements and login changes.">
        <button type="button" className="btn-secondary" disabled={!rows.length} onClick={csv}>Download CSV</button>
      </PageHeader>
      <div className="rf-bar">
        <label className="rf-field">Dairy
          <select className="rf-input" value={filter.dairy} onChange={set('dairy')}><option value="">All</option>{dairies.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        </label>
        <label className="rf-field">Action
          <select className="rf-input" value={filter.action} onChange={set('action')}><option value="">All</option>{ACTIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="rf-field">From<input type="date" className="rf-input" value={filter.from} onChange={set('from')} /></label>
        <label className="rf-field">To<input type="date" className="rf-input" value={filter.to} onChange={set('to')} /></label>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {rows.length === LIMIT && <p style={{ color: 'var(--text-muted)' }}>Showing the newest {LIMIT} entries. Narrow the filters to see older ones.</p>}
      <DataTable loading={loading} rows={rows} columns={columns} getRowKey={(r) => String(r.id)} searchPlaceholder="Search dairy or action…" />
    </Page>
  );
}
