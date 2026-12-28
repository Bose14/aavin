import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { cachedGet } from '../../lib/cachedGet';
import { formatDateTimeDDMMYYYY, formatNumber } from '../../lib/format';
import { openDairy } from '../../lib/viewDairy';
import { useDateRange } from '../../lib/useDateRange';
import { DateRangeFields } from '../../components/DateRange';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { StatCard } from '../../components/StatCard';
import { ErrorBanner } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';
import DairyControls from '../../components/DairyControls';

interface Dairy {
  id: string; name: string; short_code: string | null; report_title: string | null; report_address: string | null;
  bmcs: number; users: number; admins: number; signed_in_7d: number; last_sign_in: string | null;
  milk_litres: number; utilisation: number; tanker_trips: number; vehicle_trips: number; stock_entries: number; last_entry: string | null; agents: number; sync_status: string | null; sync_at: string | null;
}
type Modal =
  | { kind: 'dairy'; id: string | null; name: string; short_code: string; report_title: string; report_address: string }
  | { kind: 'admin'; dairy: Dairy; full_name: string; email: string; phone: string }
  | { kind: 'login'; email: string; password: string };

const nf = (v: number) => formatNumber(v, 0);
const when = (v: string | null) => (v ? formatDateTimeDDMMYYYY(v) : '—');
const DAIRY_FIELDS = [['name', 'Dairy name *'], ['short_code', 'Short code'], ['report_title', 'Report heading'], ['report_address', 'Report address']] as const;
const ADMIN_FIELDS = [['full_name', 'Full name *'], ['email', 'Email *'], ['phone', 'Mobile number']] as const;

export default function AdminSuper() {
  const dateRange = useDateRange({ by: 'month' });
  const { from, to } = dateRange.range;
  const [rows, setRows] = useState<Dairy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState<Modal | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [controls, setControls] = useState<Dairy | null>(null);
  const [notice, setNotice] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!from || !to || from > to) return;
    setLoading(true);
    setError('');
    try {
      setRows((await cachedGet<{ dairies: Dairy[] }>('/super/dairies', { from, to })).data.dairies);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the dairies.'));
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);

  const show = (m: Modal) => { setFormError(''); setModal(m); };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!modal || modal.kind === 'login') return;
    setSaving(true);
    setFormError('');
    try {
      if (modal.kind === 'dairy') {
        const body = { name: modal.name, short_code: modal.short_code, report_title: modal.report_title, report_address: modal.report_address };
        await (modal.id ? api.patch(`/super/dairies/${modal.id}`, body) : api.post('/super/dairies', body));
        setModal(null);
      } else {
        const res = await api.post<{ email: string; temp_password: string }>(`/super/dairies/${modal.dairy.id}/admin`, { full_name: modal.full_name, email: modal.email, phone: modal.phone });
        setModal({ kind: 'login', email: res.data.email, password: res.data.temp_password });
      }
      await load();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Could not save.'));
    } finally {
      setSaving(false);
    }
  };

  const announceAll = async (e: FormEvent) => {
    e.preventDefault();
    if (message === null) return;
    setSaving(true);
    setNotice('');
    try {
      await api.post('/super/announcement', { message });
      setNotice(message.trim() ? 'Announcement sent to every dairy.' : 'Announcement cleared.');
      setMessage(null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save the announcement.'));
      setMessage(null);
    } finally {
      setSaving(false);
    }
  };

  const open = (d: Dairy) => openDairy({ id: String(d.id), name: d.name });
  const sum = (k: 'bmcs' | 'users' | 'milk_litres' | 'tanker_trips') => rows.reduce((t, r) => t + r[k], 0);
  const num = (key: keyof Dairy, header: string, digits = 0): DataColumn<Dairy> => ({
    key, header, align: 'right', sortValue: (r) => Number(r[key]), render: (r) => formatNumber(Number(r[key]), digits),
  });
  const columns: DataColumn<Dairy>[] = [
    { key: 'name', header: 'Dairy', sortValue: (r) => r.name, searchValue: (r) => r.name, render: (r) => <strong>{r.name}</strong> },
    num('milk_litres', 'Milk (L)'),
    num('utilisation', 'BMC use %', 2),
    num('tanker_trips', 'Tanker trips'),
    num('bmcs', 'BMCs'),
    num('users', 'Active users'),
    num('signed_in_7d', 'Signed in (7 days)'),
    num('vehicle_trips', 'Vehicle trips'),
    num('stock_entries', 'Stock entries'),
    num('agents', 'Plant agents'),
    { key: 'sync', header: 'Portal sync', sortValue: (r) => r.sync_at ?? '', render: (r) => (r.sync_status ? `${r.sync_status} · ${when(r.sync_at)}` : '—') },
    { key: 'last_sign_in', header: 'Last sign in', sortValue: (r) => r.last_sign_in ?? '', render: (r) => when(r.last_sign_in) },
    { key: 'last_entry', header: 'Last entry', sortValue: (r) => r.last_entry ?? '', render: (r) => when(r.last_entry) },
    {
      key: 'act', header: '', render: (r) => (
        <span style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="btn-primary btn-sm" style={{ width: 'auto' }} onClick={() => open(r)}>Open</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => show({ kind: 'dairy', id: String(r.id), name: r.name, short_code: r.short_code ?? '', report_title: r.report_title ?? '', report_address: r.report_address ?? '' })}>Edit</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => show({ kind: 'admin', dairy: r, full_name: '', email: '', phone: '' })}>{r.admins ? 'Add admin' : 'Add first admin'}</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setControls(r)}>Controls</button>
        </span>
      ),
    },
  ];

  const fields = modal?.kind === 'dairy' ? DAIRY_FIELDS : modal?.kind === 'admin' ? ADMIN_FIELDS : [];
  const values = (modal ?? {}) as unknown as Record<string, string>;
  return (
    <Page>
      <PageHeader title="Super Admin" subtitle="All dairies: milk, activity and usage for the chosen period. Open a dairy to see its screens (view only, except user logins)." />
      <div className="rf-bar">
        <DateRangeFields value={dateRange} />
        <button type="button" className="btn-primary" style={{ width: 'auto', marginLeft: 'auto' }} onClick={() => show({ kind: 'dairy', id: null, name: '', short_code: '', report_title: '', report_address: '' })}>New dairy</button>
        <button type="button" className="btn-secondary" onClick={() => setMessage('')}>Announcement</button>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {notice && <div className="alert view-banner" role="status">{notice}</div>}
      {loading && <PageLoader />}
      {!loading && !error && (
        <>
          <div className="stats-grid stats-grid-row">
            <StatCard label="Dairies" value={nf(rows.length)} sub={`${nf(rows.filter((r) => r.users > 0).length)} with users`} />
            <StatCard label="Milk procured" value={`${nf(sum('milk_litres'))} L`} />
            <StatCard label="Tanker trips" value={nf(sum('tanker_trips'))} />
            <StatCard label="BMCs" value={nf(sum('bmcs'))} />
            <StatCard label="Active users" value={nf(sum('users'))} />
          </div>
          <DataTable rows={rows} columns={columns} getRowKey={(r) => String(r.id)} paginate={false} dense searchPlaceholder="Search dairy…" emptyMessage="No dairies yet." />
        </>
      )}
      {controls && <DairyControls dairy={controls} onClose={() => setControls(null)} />}
      {message !== null && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-card" onSubmit={(e) => void announceAll(e)}>
            <h3 className="modal-title">Announcement to every dairy</h3>
            <div className="entry-form" style={{ marginTop: '0.75rem' }}>
              <div className="form-group"><label>Message (leave empty to clear the banner)</label><input value={message} maxLength={300} onChange={(e) => setMessage(e.target.value)} /></div>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setMessage(null)}>Cancel</button>
              <button type="submit" className="btn-primary" style={{ width: 'auto' }} disabled={saving}>{saving ? 'Saving…' : 'Send'}</button>
            </div>
          </form>
        </div>
      )}
      {modal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-card" onSubmit={(e) => void save(e)}>
            <h3 className="modal-title">
              {modal.kind === 'dairy' ? (modal.id ? 'Edit dairy' : 'New dairy') : modal.kind === 'admin' ? `New admin — ${modal.dairy.name}` : 'Admin login created'}
            </h3>
            {formError && <div className="alert alert-error">{formError}</div>}
            <div className="entry-form" style={{ marginTop: '0.75rem' }}>
              {fields.map(([key, label]) => (
                <div className="form-group" key={key}>
                  <label>{label}</label>
                  <input value={values[key]} type={key === 'email' ? 'email' : 'text'} required={label.endsWith('*')} onChange={(e) => setModal({ ...modal, [key]: e.target.value } as Modal)} />
                </div>
              ))}
              {modal.kind === 'login' && (
                <>
                  <p style={{ margin: 0 }}>The password is shown only now and must be changed at first sign in.</p>
                  <div className="form-group"><label>Email</label><input readOnly value={modal.email} /></div>
                  <div className="form-group"><label>Temporary password</label><input readOnly value={modal.password} /></div>
                </>
              )}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setModal(null)}>{modal.kind === 'login' ? 'Done' : 'Cancel'}</button>
              {modal.kind !== 'login' && <button type="submit" className="btn-primary" style={{ width: 'auto' }} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>}
            </div>
          </form>
        </div>
      )}
    </Page>
  );
}
