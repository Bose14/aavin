import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateTimeDDMMYYYY } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';

interface AuditRow { id: number; entity_type: string; action: string; changes: Record<string, unknown>; actor_name: string | null; created_at: string; dairy_units: { name: string } | null }

const LABELS: Record<string, string> = { create: 'Dairy added', update: 'Dairy edited', pause: 'Paused', resume: 'Resumed', features: 'Modules changed', announcement: 'Announcement' };
const LOGIN_LABELS: Record<string, string> = { create: 'Login created', update: 'Login edited', activate: 'Login enabled', deactivate: 'Login disabled', change_team: 'Team changed', reset_password: 'Password reset', move_dairy: 'Moved to another dairy', grant_super_admin: 'Super admin granted', remove_super_admin: 'Super admin removed', sign_out: 'Signed out' };
const label = (r: AuditRow) => (r.entity_type === 'user' ? LOGIN_LABELS : LABELS)[r.action] ?? r.action;

export default function AdminSuperAudit() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setRows((await api.get<AuditRow[]>('/super/audit')).data);
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the log.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const columns: DataColumn<AuditRow>[] = [
    { key: 'time', header: 'Time', sortValue: (r) => r.created_at, render: (r) => formatDateTimeDDMMYYYY(r.created_at) },
    { key: 'dairy', header: 'Dairy', searchValue: (r) => r.dairy_units?.name ?? '', render: (r) => r.dairy_units?.name ?? '—' },
    { key: 'action', header: 'Action', searchValue: label, render: label },
    { key: 'actor', header: 'By', render: (r) => r.actor_name ?? '—' },
    { key: 'changes', header: 'Details', render: (r) => Object.entries(r.changes).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(', ') || '—' },
  ];

  return (
    <Page>
      <PageHeader title="Super Admin Audit Log" subtitle="Dairy changes, pauses, modules, announcements and login changes." />
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <DataTable loading={loading} rows={rows} columns={columns} getRowKey={(r) => String(r.id)} searchPlaceholder="Search dairy or action…" />
    </Page>
  );
}
