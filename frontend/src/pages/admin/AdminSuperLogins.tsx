import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { cachedGet } from '../../lib/cachedGet';
import { formatDateDDMMYYYY, getLocalTodayIso } from '../../lib/format';
import { ConfirmDialog, ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';

interface Login {
  id: string; dairy_unit_id: string; bmc_id: string | null; full_name: string; email: string; phone: string | null;
  is_active: boolean; is_super_admin: boolean; is_me: boolean; created_at: string;
  teams: { code: string } | null; dairy_units: { name: string } | null; bmcs: { name: string; bmc_code: string } | null;
}
interface Bmc { id: string; dairy_unit_id: string; name: string; bmc_code: string }
interface Dairy { id: string; name: string }
interface Form { login: Login | null; dairy: string; team: string; bmc: string; full_name: string; email: string; phone: string; password: string }
type Ask = { title: string; message: string; label: string; run: () => Promise<string> };

const TEAMS = ['ADMIN', 'GATE', 'QC', 'UNLOADING', 'PRODUCTION', 'BMC'];
/** Acts on a login as the admin of its dairy, with the same checks as Teams & Users. */
const inDairy = (login: { dairy_unit_id: string }) => ({ headers: { 'X-View-Dairy': String(login.dairy_unit_id) } });
const csv = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;

export default function AdminSuperLogins() {
  const [logins, setLogins] = useState<Login[]>([]);
  const [bmcs, setBmcs] = useState<Bmc[]>([]);
  const [dairies, setDairies] = useState<Dairy[]>([]);
  const [dairy, setDairy] = useState('');
  const [team, setTeam] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState('');
  const [ask, setAsk] = useState<Ask | null>(null);

  const load = useCallback(async () => {
    try {
      const today = getLocalTodayIso();
      const [data, overview] = await Promise.all([
        api.get<{ logins: Login[]; bmcs: Bmc[] }>('/super/logins'),
        cachedGet<{ dairies: Dairy[] }>('/super/dairies', { from: today, to: today }),
      ]);
      setLogins(data.data.logins);
      setBmcs(data.data.bmcs);
      setDairies(overview.data.dairies);
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the logins.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const confirm = async () => {
    if (!ask) return;
    setBusy(true); setError(''); setNotice('');
    try {
      setNotice(await ask.run());
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not do that.'));
    } finally {
      setBusy(false);
      setAsk(null);
    }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const { login } = form;
    const placement = { team: form.team, ...(form.team === 'BMC' ? { bmc_id: String(form.bmc) } : {}) };
    setBusy(true); setFormError(''); setNotice('');
    try {
      if (!login) {
        const res = await api.post<{ email: string; temp_password: string }>('/users', { ...placement, full_name: form.full_name, email: form.email, phone: form.phone || undefined, password: form.password || undefined }, inDairy({ dairy_unit_id: form.dairy }));
        setNotice(`Login created: ${res.data.email} — temporary password ${res.data.temp_password}`);
      } else if (form.dairy !== String(login.dairy_unit_id)) {
        await api.post(`/super/logins/${login.id}/move`, { ...placement, dairy_unit_id: form.dairy });
        setNotice(`${login.email} moved.`);
      } else {
        await api.patch(`/users/${login.id}`, { ...placement, reason: 'Changed by super admin' }, inDairy(login));
        setNotice(`${login.email} updated.`);
      }
      setForm(null);
      await load();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Could not save.'));
    } finally {
      setBusy(false);
    }
  };

  const open = (login: Login | null) => {
    setFormError('');
    setForm({ login, dairy: String(login?.dairy_unit_id ?? dairy ?? '') || String(dairies[0]?.id ?? ''), team: login?.teams?.code ?? 'ADMIN', bmc: String(login?.bmc_id ?? ''), full_name: '', email: '', phone: '', password: '' });
  };

  const reset = (u: Login) => setAsk({ title: 'Reset password?', message: `${u.email} gets a temporary password and must change it at next sign in.`, label: 'Reset', run: async () => `Temporary password for ${u.email}: ${(await api.post<{ temp_password: string }>(`/users/${u.id}/reset-password`, {}, inDairy(u))).data.temp_password}` });
  const toggle = (u: Login) => setAsk({ title: u.is_active ? 'Disable this login?' : 'Enable this login?', message: u.email, label: u.is_active ? 'Disable' : 'Enable', run: async () => { await api.patch(`/users/${u.id}`, { is_active: !u.is_active }, inDairy(u)); return `${u.email} ${u.is_active ? 'disabled' : 'enabled'}.`; } });
  const signOut = (u: Login) => setAsk({ title: 'Sign out everywhere?', message: `${u.email} has to sign in again.`, label: 'Sign out', run: async () => { await api.post(`/super/logins/${u.id}/sign-out`); return `${u.email} signed out.`; } });
  const superToggle = (u: Login) => setAsk({
    title: u.is_super_admin ? 'Remove super admin access?' : 'Make this login a super admin?',
    message: u.is_super_admin ? u.email : `${u.email} will see every dairy and control all logins. It can no longer make dairy entries.`,
    label: u.is_super_admin ? 'Remove' : 'Grant',
    run: async () => { await api.post(`/super/logins/${u.id}/super`, { is_super_admin: !u.is_super_admin }); return `${u.email}: super admin access ${u.is_super_admin ? 'removed' : 'granted'}.`; },
  });

  const rows = logins.filter((u) => (!dairy || String(u.dairy_unit_id) === dairy) && (!team || u.teams?.code === team));
  const roleOf = (u: Login) => (u.is_super_admin ? 'SUPER ADMIN' : u.teams?.code ?? '—');

  const exportCsv = () => {
    const lines = [['Dairy', 'Name', 'Login ID', 'Role', 'BMC', 'Status'], ...rows.map((u) => [u.dairy_units?.name ?? '', u.full_name, u.email, roleOf(u), u.bmcs?.name ?? '', u.is_active ? 'Active' : 'Disabled'])];
    const url = URL.createObjectURL(new Blob([lines.map((l) => l.map(csv).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aavin-logins.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const action = (text: string, onClick: () => void) => <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={onClick}>{text}</button>;
  const columns: DataColumn<Login>[] = [
    { key: 'dairy', header: 'Dairy', sortValue: (r) => r.dairy_units?.name ?? '', render: (r) => r.dairy_units?.name ?? '—' },
    { key: 'name', header: 'Name', sortValue: (r) => r.full_name, searchValue: (r) => `${r.full_name} ${r.email}`, render: (r) => <strong>{r.full_name}</strong> },
    { key: 'email', header: 'Login ID', sortValue: (r) => r.email, render: (r) => r.email },
    { key: 'role', header: 'Role', sortValue: roleOf, render: roleOf },
    { key: 'bmc', header: 'BMC', render: (r) => (r.bmcs ? `${r.bmcs.name} (${r.bmcs.bmc_code})` : '—') },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={r.is_active ? 'green' : 'red'}>{r.is_active ? 'Active' : 'Disabled'}</StatusBadge> },
    { key: 'created', header: 'Created', sortValue: (r) => r.created_at, render: (r) => formatDateDDMMYYYY(r.created_at) },
    {
      key: 'act', header: '', render: (r) => (r.is_me ? 'You' : (
        <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {!r.is_super_admin && <>{action('Change', () => open(r))}{action('Reset password', () => reset(r))}{action(r.is_active ? 'Disable' : 'Enable', () => toggle(r))}</>}
          {action('Sign out', () => signOut(r))}
          {action(r.is_super_admin ? 'Remove super admin' : 'Make super admin', () => superToggle(r))}
        </span>
      )),
    },
  ];

  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  return (
    <Page>
      <PageHeader title="Logins" subtitle="Every login of every dairy." />
      <div className="rf-bar">
        <label className="rf-field">Dairy
          <select className="rf-input" value={dairy} onChange={(e) => setDairy(e.target.value)}>
            <option value="">All dairies</option>
            {dairies.map((d) => <option key={d.id} value={String(d.id)}>{d.name}</option>)}
          </select>
        </label>
        <label className="rf-field">Team
          <select className="rf-input" value={team} onChange={(e) => setTeam(e.target.value)}>
            <option value="">All teams</option>
            {TEAMS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <button type="button" className="btn-primary" style={{ width: 'auto', marginLeft: 'auto' }} disabled={!dairies.length} onClick={() => open(null)}>New login</button>
        <button type="button" className="btn-secondary" disabled={!rows.length} onClick={exportCsv}>Export CSV</button>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {notice && <div className="alert view-banner" role="status">{notice}</div>}
      <DataTable loading={loading} rows={rows} columns={columns} getRowKey={(r) => String(r.id)} dense searchPlaceholder="Search name or login ID…" emptyMessage="No logins." />
      <ConfirmDialog open={!!ask} title={ask?.title ?? ''} message={ask?.message ?? ''} confirmLabel={ask?.label} loading={busy} onConfirm={() => void confirm()} onCancel={() => setAsk(null)} />
      {form && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-card" onSubmit={(e) => void save(e)}>
            <h3 className="modal-title">{form.login ? `Change — ${form.login.email}` : 'New login'}</h3>
            {formError && <div className="alert alert-error">{formError}</div>}
            <div className="entry-form" style={{ marginTop: '0.75rem' }}>
              <div className="form-group"><label>Dairy</label>
                <select value={form.dairy} onChange={(e) => set({ dairy: e.target.value, bmc: '' })}>{dairies.map((d) => <option key={d.id} value={String(d.id)}>{d.name}</option>)}</select>
              </div>
              <div className="form-group"><label>Team</label>
                <select value={form.team} onChange={(e) => set({ team: e.target.value, bmc: '' })}>{TEAMS.map((t) => <option key={t} value={t}>{t}</option>)}</select>
              </div>
              {form.team === 'BMC' && (
                <div className="form-group"><label>BMC</label>
                  <select required value={form.bmc} onChange={(e) => set({ bmc: e.target.value })}>
                    <option value="">Select BMC…</option>
                    {bmcs.filter((b) => String(b.dairy_unit_id) === form.dairy).map((b) => <option key={b.id} value={String(b.id)}>{b.name} ({b.bmc_code})</option>)}
                  </select>
                </div>
              )}
              {!form.login && (
                <>
                  <div className="form-group"><label>Full name *</label><input required value={form.full_name} onChange={(e) => set({ full_name: e.target.value })} /></div>
                  <div className="form-group"><label>Email *</label><input required type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} /></div>
                  <div className="form-group"><label>Mobile number</label><input value={form.phone} onChange={(e) => set({ phone: e.target.value })} /></div>
                  <div className="form-group"><label>Password (8+ characters; empty makes one)</label><input minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => set({ password: e.target.value })} /></div>
                </>
              )}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setForm(null)}>Cancel</button>
              <button type="submit" className="btn-primary" style={{ width: 'auto' }} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </div>
      )}
    </Page>
  );
}
