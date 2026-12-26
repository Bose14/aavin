import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';
import { useReportConfig } from '../../lib/useReportConfig';
import type { ReportSetting } from '../../lib/useReportConfig';

interface NormRow { key: string; group: string; label: string; unit: string; standard: number; min: number; max: number; value: number; changed: boolean }

/** Unit Setup: what this dairy unit uses. Reports are on until switched off. Admin and the production head change it. */
export default function UnitSetup() {
  const { cfg, error: loadError, reload } = useReportConfig();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const canEdit = cfg?.can_edit === true;
  // norms: numbers this dairy sets for itself (tray size, tolerance, shift end ...); blank / standard value until changed
  const [norms, setNorms] = useState<NormRow[] | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const loadNorms = useCallback(async () => {
    try { setNorms((await api.get<{ norms: NormRow[] }>('/mfg/config/norms')).data.norms); setTyped({}); } catch (err) { setError(getApiErrorMessage(err, 'Could not load the norms.')); }
  }, []);
  useEffect(() => { void loadNorms(); }, [loadNorms]);
  const saveNorm = async (r: NormRow, value: number | null) => {
    setBusy(r.key); setError('');
    try { await api.put(`/mfg/config/norms/${r.key}`, { value }); await loadNorms(); } catch (err) { setError(getApiErrorMessage(err, 'Could not save the norm.')); } finally { setBusy(''); }
  };
  const toggle = async (r: ReportSetting) => {
    setBusy(r.key); setError('');
    try { await api.put(`/mfg/config/reports/${r.key}`, { enabled: !r.enabled }); await reload(); } catch (err) { setError(getApiErrorMessage(err, 'Could not change the report.')); } finally { setBusy(''); }
  };
  const columns: DataColumn<ReportSetting>[] = [
    { key: 'title', header: 'Report', render: (r) => r.title, sortValue: (r) => r.title },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={r.enabled ? 'green' : 'grey'}>{r.enabled ? 'On' : 'Off'}</StatusBadge>, sortValue: (r) => String(r.enabled) },
    { key: 'switch', header: '', render: (r) => (canEdit ? <button className="btn btn-secondary btn-sm" disabled={busy === r.key} onClick={() => void toggle(r)}>{r.enabled ? 'Turn off' : 'Turn on'}</button> : null) },
  ];
  const normColumns: DataColumn<NormRow>[] = [
    { key: 'group', header: 'For', render: (r) => r.group, sortValue: (r) => r.group },
    { key: 'label', header: 'Norm', render: (r) => r.label, sortValue: (r) => r.label },
    { key: 'unit', header: 'Unit', render: (r) => r.unit },
    { key: 'standard', header: 'Standard', align: 'right', render: (r) => r.standard },
    {
      key: 'value', header: 'This dairy', align: 'right',
      render: (r) => (canEdit
        ? <input className="cell-input" style={{ width: 90, textAlign: 'right', fontWeight: r.changed ? 700 : 400 }} inputMode="decimal" value={typed[r.key] ?? String(r.value)} onChange={(e) => setTyped({ ...typed, [r.key]: e.target.value })} />
        : <span style={{ fontWeight: r.changed ? 700 : 400 }}>{r.value}</span>),
    },
    {
      key: 'save', header: '',
      render: (r) => (canEdit ? (
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn btn-primary btn-sm" disabled={busy === r.key || typed[r.key] == null || typed[r.key] === String(r.value)} onClick={() => void saveNorm(r, typed[r.key] === '' ? NaN : Number(typed[r.key]))}>Save</button>
          {r.changed && <button className="btn btn-secondary btn-sm" disabled={busy === r.key} onClick={() => void saveNorm(r, null)}>Use standard</button>}
        </div>
      ) : null),
    },
  ];
  return (
    <Page>
      <PageHeader title="Unit Setup" subtitle={`Choose which reports this dairy unit uses. A report that is off is hidden from the menu and closed. ${canEdit ? '' : 'Only the admin or the production head can change this.'}`} />
      {(error || loadError) && <ErrorBanner message={error || 'Could not load the setup.'} />}
      <DataTable loading={cfg == null && !loadError} rows={cfg?.reports ?? []} columns={columns} getRowKey={(r) => r.key} paginate={false} dense emptyMessage="No reports." />
      <PageHeader title="Norms" subtitle="Numbers this dairy uses in its screens and reports. The standard value applies until you change it." />
      <DataTable loading={norms == null} rows={norms ?? []} columns={normColumns} getRowKey={(r) => r.key} paginate={false} dense emptyMessage="No norms." />
    </Page>
  );
}
