import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateTimeDDMMYYYY } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';

interface AuditRow {
  id: number;
  actor_email: string;
  action: string;
  target_unit_id: number | null;
  target_user_id: number | null;
  details: Record<string, unknown>;
  created_at: string;
}

export default function SuperAdminAudit() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setRows((await api.get<AuditRow[]>('/super-admin/audit')).data ?? []);
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load audit log.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const columns: DataColumn<AuditRow>[] = [
    { key: 'time', header: 'Time', render: (r) => formatDateTimeDDMMYYYY(r.created_at), sortValue: (r) => r.created_at },
    { key: 'actor', header: 'Actor', render: (r) => r.actor_email, searchValue: (r) => `${r.actor_email} ${r.action}` },
    { key: 'action', header: 'Action', render: (r) => <StatusBadge tone={r.action.includes('pause') ? 'red' : 'indigo'}>{r.action}</StatusBadge> },
    { key: 'details', header: 'Details', render: (r) => <code style={{ fontSize: '0.78rem' }}>{JSON.stringify(r.details)}</code> },
  ];

  return (
    <Page>
      <PageHeader title="Super Admin Audit Log" subtitle="Every unit pause/resume, feature toggle, login creation, and password reset." />
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <DataTable loading={loading} rows={rows} columns={columns} getRowKey={(r) => String(r.id)} searchPlaceholder="Search actor or action…" />
    </Page>
  );
}
