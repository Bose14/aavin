import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY } from '../../lib/format';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Page, PageHeader } from '../../components/PageLayout';

interface UnitOption { id: string; name: string }
interface BmcOption { id: string; dairy_unit_id: string; name: string; bmc_code: string }
interface SuperUserRow {
  id: string;
  id_token: string;
  dairy_unit_id: string;
  bmc_id: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  shift: string;
  sub_role: string;
  is_active: boolean;
  is_super_admin: boolean;
  created_at: string;
  teams: { id: string; code: string; name: string } | null;
  dairy_units: { id: string; name: string } | null;
  bmcs: { id: string; name: string; bmc_code: string } | null;
}

const TEAMS = ['ADMIN', 'GATE', 'QC', 'UNLOADING', 'PRODUCTION', 'BMC'] as const;

export default function SuperAdminUsers() {
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [bmcs, setBmcs] = useState<BmcOption[]>([]);
  const [users, setUsers] = useState<SuperUserRow[]>([]);
  const [unitFilter, setUnitFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create / Assign modal
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    dairy_unit_id: '',
    team: 'ADMIN',
    bmc_id: '',
    full_name: '',
    email: '',
    phone: '',
    shift: 'General',
    sub_role: 'operator',
    password: '',
    is_super_admin: false,
  });

  // Reassign modal
  const [editUser, setEditUser] = useState<SuperUserRow | null>(null);
  const [editPatch, setEditPatch] = useState({ dairy_unit_id: '', team: 'ADMIN', bmc_id: '', is_super_admin: false });

  const load = useCallback(async () => {
    try {
      const [uRes, bRes, usrRes] = await Promise.all([
        api.get<{ units: UnitOption[] }>('/super-admin/units'),
        api.get<BmcOption[]>('/super-admin/bmcs'),
        api.get<SuperUserRow[]>('/super-admin/users'),
      ]);
      const unitList = uRes.data.units ?? [];
      setUnits(unitList);
      setBmcs(bRes.data ?? []);
      setUsers(usrRes.data ?? []);
      setForm((cur) => ({ ...cur, dairy_unit_id: cur.dairy_unit_id || unitList[0]?.id || '' }));
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load login IDs.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => users.filter((u) => {
    if (unitFilter && String(u.dairy_unit_id) !== unitFilter) return false;
    if (roleFilter === 'SUPER_ADMIN') return u.is_super_admin;
    if (roleFilter && u.teams?.code !== roleFilter) return false;
    return true;
  }), [users, unitFilter, roleFilter]);

  const createLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api.post<{ user: { email: string; full_name: string }; temporary_password: string }>('/super-admin/users', {
        ...form,
        phone: form.phone.trim() || null,
        password: form.password.trim() || undefined,
      });
      setShowCreate(false);
      setForm((cur) => ({ ...cur, full_name: '', email: '', phone: '', password: '', bmc_id: '', is_super_admin: false }));
      setNotice(`Assigned Login ID: ${res.data.user.email} | Password: ${res.data.temporary_password}`);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not create login ID.'));
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api.patch(`/super-admin/users/${editUser.id}`, {
        dairy_unit_id: editPatch.dairy_unit_id,
        team: editPatch.team,
        bmc_id: editPatch.team === 'BMC' ? editPatch.bmc_id : undefined,
        is_super_admin: editPatch.is_super_admin,
      });
      setEditUser(null);
      setNotice(`Updated access for ${editUser.email}.`);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not update user.'));
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (u: SuperUserRow) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api.patch(`/super-admin/users/${u.id}`, { is_active: u.is_active === false });
      setNotice(`${u.email} ${u.is_active === false ? 'activated' : 'deactivated'}.`);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not update status.'));
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async (u: SuperUserRow) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api.post<{ temporary_password: string }>(`/super-admin/users/${u.id}/reset-password`);
      setNotice(`Password reset for ${u.email} | Temporary Password: ${res.data.temporary_password}`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not reset password.'));
    } finally {
      setBusy(false);
    }
  };

  const forceSignOut = async (u: SuperUserRow) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api.post(`/super-admin/users/${u.id}/sign-out`);
      setNotice(`Signed out active sessions for ${u.email}.`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not revoke session.'));
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const header = ['Dairy Unit', 'Full Name', 'Login ID (Email)', 'ID Token', 'Role', 'BMC', 'Status'];
    const lines = [
      header.join(','),
      ...rows.map((r) => [
        `"${(r.dairy_units?.name ?? '').replace(/"/g, '""')}"`,
        `"${(r.full_name ?? '').replace(/"/g, '""')}"`,
        `"${(r.email ?? '').replace(/"/g, '""')}"`,
        r.id_token,
        r.is_super_admin ? 'SUPER_ADMIN' : (r.teams?.code ?? ''),
        `"${(r.bmcs?.name ?? '').replace(/"/g, '""')}"`,
        r.is_active === false ? 'Inactive' : 'Active',
      ].join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aavin-login-ids.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const columns: DataColumn<SuperUserRow>[] = [
    { key: 'unit', header: 'Dairy Unit', render: (r) => r.dairy_units?.name ?? '—', sortValue: (r) => r.dairy_units?.name ?? '' },
    { key: 'name', header: 'Name', render: (r) => <strong>{r.full_name}</strong>, sortValue: (r) => r.full_name, searchValue: (r) => `${r.full_name} ${r.email} ${r.id_token}` },
    { key: 'email', header: 'Login ID', render: (r) => <code>{r.email}</code>, sortValue: (r) => r.email },
    { key: 'role', header: 'Role', render: (r) => (
      <StatusBadge tone={r.is_super_admin ? 'indigo' : 'grey'}>
        {r.is_super_admin ? 'SUPER ADMIN' : (r.teams?.code ?? '—')}
      </StatusBadge>
    ) },
    { key: 'bmc', header: 'BMC', render: (r) => r.bmcs ? `${r.bmcs.name} (${r.bmcs.bmc_code})` : '—' },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={r.is_active === false ? 'red' : 'green'}>{r.is_active === false ? 'Inactive' : 'Active'}</StatusBadge> },
    { key: 'created', header: 'Created', render: (r) => formatDateDDMMYYYY(r.created_at), sortValue: (r) => r.created_at },
    { key: 'actions', header: 'Actions', render: (r) => (
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
          setEditUser(r);
          setEditPatch({ dairy_unit_id: String(r.dairy_unit_id), team: r.teams?.code ?? 'ADMIN', bmc_id: r.bmc_id ? String(r.bmc_id) : '', is_super_admin: Boolean(r.is_super_admin) });
        }}>Reassign</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void resetPassword(r)}>Reset PW</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void forceSignOut(r)}>Sign Out</button>
        <button type="button" className={`btn btn-sm ${uTone(r)}`} disabled={busy} onClick={() => void toggleActive(r)}>
          {r.is_active === false ? 'Activate' : 'Disable'}
        </button>
      </div>
    ) },
  ];

  const unitBmcs = bmcs.filter((b) => String(b.dairy_unit_id) === form.dairy_unit_id);
  const editUnitBmcs = bmcs.filter((b) => String(b.dairy_unit_id) === editPatch.dairy_unit_id);

  return (
    <Page>
      <PageHeader title="Login IDs & Access" subtitle="View, assign, reset, and control login IDs across all dairy units.">
        <button type="button" className="btn btn-secondary" onClick={exportCsv}>Export CSV</button>
        <button type="button" className="btn btn-primary" onClick={() => setShowCreate(true)}>+ Assign Login ID</button>
      </PageHeader>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {notice && (
        <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', padding: '10px 14px', borderRadius: 8, marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <span>{notice}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setNotice('')}>Dismiss</button>
        </div>
      )}

      <DataTable
        loading={loading}
        rows={rows}
        columns={columns}
        getRowKey={(r) => String(r.id)}
        searchPlaceholder="Search name, login ID or token…"
        filters={[
          { key: 'unit', label: 'Dairy Unit', type: 'select', value: unitFilter, onChange: setUnitFilter, options: [{ value: '', label: 'All Units' }, ...units.map((u) => ({ value: String(u.id), label: u.name }))] },
          { key: 'role', label: 'Role', type: 'select', value: roleFilter, onChange: setRoleFilter, options: [{ value: '', label: 'All Roles' }, { value: 'SUPER_ADMIN', label: 'Super Admin' }, ...TEAMS.map((t) => ({ value: t, label: t }))] },
        ]}
        onClearFilters={() => { setUnitFilter(''); setRoleFilter(''); }}
        filtersActive={Boolean(unitFilter || roleFilter)}
      />

      {showCreate && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowCreate(false)}>
          <form className="modal-card" style={{ maxWidth: 520, width: '100%', padding: 20 }} onSubmit={(e) => void createLogin(e)} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Assign / Create Login ID</h3>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowCreate(false)}>✕</button>
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              <label className="field">Dairy Unit *
                <select className="field-input" value={form.dairy_unit_id} onChange={(e) => setForm({ ...form, dairy_unit_id: e.target.value, bmc_id: '' })} required>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.88rem', fontWeight: 600 }}>
                <input type="checkbox" checked={form.is_super_admin} onChange={(e) => setForm({ ...form, is_super_admin: e.target.checked })} />
                Grant Azhizen Super Admin access
              </label>
              {!form.is_super_admin && (
                <label className="field">Team / Role *
                  <select className="field-input" value={form.team} onChange={(e) => setForm({ ...form, team: e.target.value })}>
                    {TEAMS.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
              )}
              {!form.is_super_admin && form.team === 'BMC' && (
                <label className="field">BMC *
                  <select className="field-input" value={form.bmc_id} onChange={(e) => setForm({ ...form, bmc_id: e.target.value })} required>
                    <option value="">Select BMC…</option>
                    {unitBmcs.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.bmc_code})</option>)}
                  </select>
                </label>
              )}
              <label className="field">Full Name *<input className="field-input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required /></label>
              <label className="field">Login Email / ID *<input type="email" className="field-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <label className="field">Phone<input className="field-input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
                <label className="field">Password (blank = auto)<input className="field-input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create Login'}</button>
            </div>
          </form>
        </div>
      )}

      {editUser && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setEditUser(null)}>
          <form className="modal-card" style={{ maxWidth: 460, width: '100%', padding: 20 }} onSubmit={(e) => void saveEdit(e)} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Reassign — {editUser.email}</h3>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditUser(null)}>✕</button>
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              <label className="field">Dairy Unit
                <select className="field-input" value={editPatch.dairy_unit_id} onChange={(e) => setEditPatch({ ...editPatch, dairy_unit_id: e.target.value, bmc_id: '' })}>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
              <label className="field">Team / Role
                <select className="field-input" value={editPatch.team} onChange={(e) => setEditPatch({ ...editPatch, team: e.target.value })}>
                  {TEAMS.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              {editPatch.team === 'BMC' && (
                <label className="field">BMC
                  <select className="field-input" value={editPatch.bmc_id} onChange={(e) => setEditPatch({ ...editPatch, bmc_id: e.target.value })} required>
                    <option value="">Select BMC…</option>
                    {editUnitBmcs.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.bmc_code})</option>)}
                  </select>
                </label>
              )}
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.88rem', fontWeight: 600 }}>
                <input type="checkbox" checked={editPatch.is_super_admin} onChange={(e) => setEditPatch({ ...editPatch, is_super_admin: e.target.checked })} />
                Azhizen Super Admin
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditUser(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
            </div>
          </form>
        </div>
      )}
    </Page>
  );
}

function uTone(u: SuperUserRow) {
  return u.is_active === false ? 'btn-primary' : 'btn-danger';
}
