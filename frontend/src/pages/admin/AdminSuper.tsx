import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateTimeDDMMYYYY, formatNumber, getLocalTodayIso } from '../../lib/format';
import { openDairy } from '../../lib/viewDairy';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { ConfirmDialog, ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import NewDairyDialog from '../../components/NewDairyDialog';

interface Dairy {
  id: string; name: string; short_code: string | null; report_title: string | null; report_address: string | null;
  bmcs: number; users: number; admins: number; last_sign_in: string | null; paused: boolean; paused_reason: string | null;
}
interface Edit { id: string; name: string; short_code: string; report_title: string; report_address: string }

const FIELDS = [['name', 'Dairy name *'], ['short_code', 'Short code'], ['report_title', 'Report heading'], ['report_address', 'Report address']] as const;

export default function AdminSuper() {
  const [rows, setRows] = useState<Dairy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState<Edit | null>(null);
  const [formError, setFormError] = useState('');
  const [creating, setCreating] = useState(false);
  const [power, setPower] = useState<Dairy | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const today = getLocalTodayIso();
      setRows((await api.get<{ dairies: Dairy[] }>('/super/dairies', { params: { from: today, to: today } })).data.dairies);
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the dairies.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    setBusy(true); setFormError('');
    try {
      const { id, ...body } = edit;
      await api.patch(`/super/dairies/${id}`, body);
      setEdit(null);
      await load();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Could not save.'));
    } finally {
      setBusy(false);
    }
  };

  const togglePower = async () => {
    if (!power) return;
    setBusy(true); setError('');
    try {
      await api.patch(`/super/controls/${power.id}`, { is_active: power.paused });
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not change the dairy.'));
    } finally {
      setBusy(false);
      setPower(null);
    }
  };

  const count = (key: 'bmcs' | 'users' | 'admins', header: string): DataColumn<Dairy> => ({ key, header, align: 'right', sortValue: (r) => r[key], render: (r) => formatNumber(r[key], 0) });
  const columns: DataColumn<Dairy>[] = [
    { key: 'name', header: 'Dairy', sortValue: (r) => r.name, searchValue: (r) => `${r.name} ${r.short_code ?? ''}`, render: (r) => <strong>{r.name}</strong> },
    { key: 'short_code', header: 'Code', sortValue: (r) => r.short_code ?? '', render: (r) => r.short_code ?? '—' },
    { key: 'status', header: 'Status', sortValue: (r) => (r.paused ? 1 : 0), render: (r) => <span title={r.paused_reason ?? ''}><StatusBadge tone={r.paused ? 'amber' : 'green'}>{r.paused ? 'Inactive' : 'Active'}</StatusBadge></span> },
    count('bmcs', 'BMCs'),
    count('users', 'Users'),
    count('admins', 'Admins'),
    { key: 'last_sign_in', header: 'Last sign in', sortValue: (r) => r.last_sign_in ?? '', render: (r) => (r.last_sign_in ? formatDateTimeDDMMYYYY(r.last_sign_in) : '—') },
    {
      key: 'act', header: 'Actions', render: (r) => (
        <span style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="btn-secondary btn-sm" onClick={() => { setFormError(''); setEdit({ id: String(r.id), name: r.name, short_code: r.short_code ?? '', report_title: r.report_title ?? '', report_address: r.report_address ?? '' }); }}>Edit</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setPower(r)}>{r.paused ? 'Activate' : 'Deactivate'}</button>
          <button type="button" className="btn-primary btn-sm" style={{ width: 'auto' }} onClick={() => openDairy({ id: String(r.id), name: r.name })}>Switch</button>
        </span>
      ),
    },
  ];

  return (
    <Page>
      <PageHeader title="Dairy Union" subtitle="All dairies of the union. Edit a dairy, activate or deactivate it, or switch to its dashboard." />
      <div className="rf-bar">
        <button type="button" className="btn-primary" style={{ width: 'auto', marginLeft: 'auto' }} onClick={() => setCreating(true)}>New dairy</button>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading && <PageLoader />}
      {!loading && <DataTable rows={rows} columns={columns} getRowKey={(r) => String(r.id)} paginate={false} dense searchPlaceholder="Search dairy…" />}
      {creating && <NewDairyDialog onClose={() => setCreating(false)} onCreated={() => void load()} />}
      <ConfirmDialog
        open={!!power}
        title={power?.paused ? 'Activate dairy' : 'Deactivate dairy'}
        message={power?.paused ? `Let ${power.name} sign in and work again?` : `${power?.name} and all its logins will be blocked until you activate it again.`}
        confirmLabel={power?.paused ? 'Activate' : 'Deactivate'}
        danger={!power?.paused}
        loading={busy}
        onConfirm={() => void togglePower()}
        onCancel={() => setPower(null)}
      />
      {edit && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-card" onSubmit={(e) => void save(e)}>
            <h3 className="modal-title">Edit dairy</h3>
            {formError && <div className="alert alert-error">{formError}</div>}
            <div className="entry-form" style={{ marginTop: '0.75rem' }}>
              {FIELDS.map(([key, label]) => (
                <div className="form-group" key={key}>
                  <label>{label}</label>
                  <input value={edit[key]} required={label.endsWith('*')} onChange={(e) => setEdit({ ...edit, [key]: e.target.value })} />
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button>
              <button type="submit" className="btn-primary" style={{ width: 'auto' }} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </div>
      )}
    </Page>
  );
}
