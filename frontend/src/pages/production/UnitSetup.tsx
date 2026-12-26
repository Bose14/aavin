import { useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { useReportConfig } from '../../lib/useReportConfig';
import type { ReportSetting } from '../../lib/useReportConfig';

/** Unit Setup: what this dairy unit uses. Reports are on until switched off. Admin and the production head change it. */
export default function UnitSetup() {
  const { cfg, error: loadError, reload } = useReportConfig();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const canEdit = cfg?.can_edit === true;
  const toggle = async (r: ReportSetting) => {
    setBusy(r.key); setError('');
    try { await api.put(`/mfg/config/reports/${r.key}`, { enabled: !r.enabled }); await reload(); } catch (err) { setError(getApiErrorMessage(err, 'Could not change the report.')); } finally { setBusy(''); }
  };
  const columns: DataColumn<ReportSetting>[] = [
    { key: 'title', header: 'Report', render: (r) => r.title, sortValue: (r) => r.title },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={r.enabled ? 'green' : 'grey'}>{r.enabled ? 'On' : 'Off'}</StatusBadge>, sortValue: (r) => String(r.enabled) },
    { key: 'switch', header: '', render: (r) => (canEdit ? <button className="btn btn-secondary btn-sm" disabled={busy === r.key} onClick={() => void toggle(r)}>{r.enabled ? 'Turn off' : 'Turn on'}</button> : null) },
  ];
  return (
    <Page>
      <PageHeader title="Unit Setup" subtitle={`Choose which reports this dairy unit uses. A report that is off is hidden from the menu and closed. ${canEdit ? '' : 'Only the admin or the production head can change this.'}`} />
      {(error || loadError) && <ErrorBanner message={error || 'Could not load the setup.'} />}
      <DataTable loading={cfg == null && !loadError} rows={cfg?.reports ?? []} columns={columns} getRowKey={(r) => r.key} paginate={false} dense emptyMessage="No reports." />
    </Page>
  );
}
