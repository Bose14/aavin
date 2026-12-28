import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateTimeDDMMYYYY } from '../../lib/format';
import { ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';

interface AuditRow { id: number; action: string; changes: Record<string, unknown>; actor_name: string | null; created_at: string; dairy_units: { name: string } | null }

const LABELS: Record<string, string> = { create: 'Dairy added', update: 'Dairy edited', pause: 'Paused', resume: 'Resumed', features: 'Modules changed', announcement: 'Announcement' };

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
    { key: 'action', header: 'Action', searchValue: (r) => LABELS[r.action] ?? r.action, render: (r) => LABELS[r.action] ?? r.action },
    { key: 'actor', header: 'By', render: (r) => r.actor_name ?? '—' },
    { key: 'changes', header: 'Details', render: (r) => Object.entries(r.changes).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(', ') || '—' },
  ];

  return (
    <Page>
      <PageHeader title="Super Admin Audit Log" subtitle="Dairies added or edited, paused or resumed, modules and announcements." />
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      <DataTable loading={loading} rows={rows} columns={columns} getRowKey={(r) => String(r.id)} searchPlaceholder="Search dairy or action…" />
    </Page>
  );
}
