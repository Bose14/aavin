import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateDDMMYYYY } from '../../lib/format';
import { UNIT_FEATURES } from '../../lib/unitFeatures';
import type { UnitFeatureKey } from '../../lib/unitFeatures';
import { ErrorBanner, StatusBadge } from '../../components/UiPrimitives';
import { PageLoader } from '../../components/LoadingSpinner';
import { Page, PageHeader } from '../../components/PageLayout';

interface DairyUnitRow {
  id: string;
  id_token: string;
  name: string;
  code: string | null;
  is_active: boolean;
  paused_reason: string | null;
  paused_at: string | null;
  features: Record<UnitFeatureKey, boolean>;
  report_title: string | null;
  report_address: string | null;
  milk_mode: 'tanker' | 'direct' | 'both';
  announcement: string | null;
  user_count: number;
  active_user_count: number;
  bmc_count: number;
  active_bmc_count: number;
  last_trip_date: string | null;
  last_sync_status: string | null;
  last_sync_at: string | null;
  agent_count: number;
}

export default function SuperAdminUnits() {
  const navigate = useNavigate();
  const [units, setUnits] = useState<DairyUnitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // Add new unit modal
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newMode, setNewMode] = useState<'tanker' | 'direct' | 'both'>('tanker');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');

  // Feature toggles modal
  const [featureUnit, setFeatureUnit] = useState<DairyUnitRow | null>(null);
  const [featureDraft, setFeatureDraft] = useState<Record<UnitFeatureKey, boolean>>({} as Record<UnitFeatureKey, boolean>);

  // Branding / Settings modal
  const [editUnit, setEditUnit] = useState<DairyUnitRow | null>(null);
  const [editForm, setEditForm] = useState({ name: '', milk_mode: 'tanker' as 'tanker' | 'direct' | 'both', report_title: '', report_address: '', announcement: '' });

  // Pause confirm modal
  const [pauseTarget, setPauseTarget] = useState<DairyUnitRow | null>(null);
  const [pauseReason, setPauseReason] = useState('');

  // Global announcement bar
  const [broadcastMsg, setBroadcastMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get<{ units: DairyUnitRow[] }>('/super-admin/units');
      setUnits(res.data.units ?? []);
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load dairy units.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const activeCount = units.filter((u) => u.is_active !== false).length;
  const pausedCount = units.length - activeCount;
  const totalActiveUsers = units.reduce((s, u) => s + (u.active_user_count || 0), 0);

  const handleTogglePause = async (u: DairyUnitRow, nextActive: boolean, reason?: string) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api.patch(`/super-admin/units/${u.id}`, {
        is_active: nextActive,
        paused_reason: nextActive ? '' : (reason || 'Paused by Azhizen Super Admin.'),
      });
      setPauseTarget(null);
      setPauseReason('');
      setNotice(`${u.name} has been ${nextActive ? 'resumed' : 'paused'}.`);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not update unit status.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api.post<{ unit: DairyUnitRow; admin_created: { email: string; tempPassword: string } | null }>('/super-admin/units', {
        name: newName.trim(),
        code: newCode.trim() || undefined,
        milk_mode: newMode,
        admin_email: newAdminEmail.trim() || undefined,
        admin_name: newAdminName.trim() || undefined,
        admin_password: newAdminPass.trim() || undefined,
      });
      setShowAdd(false);
      setNewName(''); setNewCode(''); setNewAdminEmail(''); setNewAdminName(''); setNewAdminPass('');
      setNotice(
        res.data.admin_created
          ? `Created ${res.data.unit.name}. Admin Login: ${res.data.admin_created.email} | Temp Password: ${res.data.admin_created.tempPassword}`
          : `Created ${res.data.unit.name} with all features enabled.`,
      );
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not create dairy unit.'));
    } finally {
      setBusy(false);
    }
  };

  const saveFeatures = async () => {
    if (!featureUnit) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api.patch(`/super-admin/units/${featureUnit.id}`, { features: featureDraft });
      setNotice(`Updated enabled features for ${featureUnit.name}.`);
      setFeatureUnit(null);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save feature toggles.'));
    } finally {
      setBusy(false);
    }
  };

  const saveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUnit) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api.patch(`/super-admin/units/${editUnit.id}`, editForm);
      setNotice(`Updated settings for ${editForm.name || editUnit.name}.`);
      setEditUnit(null);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save unit settings.'));
    } finally {
      setBusy(false);
    }
  };

  const sendBroadcast = async (msg: string | null) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api.post('/super-admin/announcement', { message: msg });
      setNotice(msg ? 'Broadcast announcement pushed to all dairy units.' : 'Cleared announcement across all units.');
      if (!msg) setBroadcastMsg('');
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not update announcement.'));
    } finally {
      setBusy(false);
    }
  };

  const switchIntoUnit = (u: DairyUnitRow) => {
    localStorage.setItem('aavin_super_unit_id', u.id);
    localStorage.setItem('aavin_super_unit_name', u.name);
    navigate('/admin/tanker');
  };

  return (
    <Page>
      <PageHeader title="Dairy Units (Azhizen Control)" subtitle="Manage Namakkal, Dindigul, Salem and all onboarded areas. Pause/resume access, toggle module features, or inspect any unit.">
        <button type="button" className="btn btn-primary" onClick={() => setShowAdd(true)}>+ Add New Area</button>
      </PageHeader>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {notice && (
        <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', padding: '10px 14px', borderRadius: 8, marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <span>{notice}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setNotice('')}>Dismiss</button>
        </div>
      )}

      {loading ? <PageLoader /> : (
        <>
          <div className="stats-grid" style={{ marginBottom: 16 }}>
            <div className="stat-card"><div className="stat-label">Total Dairy Units</div><div className="stat-value">{units.length}</div></div>
            <div className="stat-card"><div className="stat-label">Active Units</div><div className="stat-value">{activeCount}</div></div>
            <div className="stat-card"><div className="stat-label">Paused Units</div><div className="stat-value">{pausedCount}</div></div>
            <div className="stat-card"><div className="stat-label">Active Logins</div><div className="stat-value">{totalActiveUsers}</div></div>
          </div>

          <div className="card" style={{ padding: 14, marginBottom: 16, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <strong style={{ fontSize: '0.88rem' }}>Global Announcement:</strong>
            <input
              className="field-input"
              style={{ flex: '1 1 260px', minWidth: 0 }}
              placeholder="e.g. Scheduled update tonight 11:00 PM - 11:15 PM"
              value={broadcastMsg}
              onChange={(e) => setBroadcastMsg(e.target.value)}
            />
            <button type="button" className="btn btn-primary btn-sm" disabled={busy || !broadcastMsg.trim()} onClick={() => void sendBroadcast(broadcastMsg)}>Broadcast to All</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void sendBroadcast(null)}>Clear Banner</button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 14 }}>
            {units.map((u) => {
              const enabledCount = Object.values(u.features).filter(Boolean).length;
              return (
                <div key={u.id} className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, borderColor: u.is_active === false ? '#fca5a5' : undefined }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '1.08rem', color: '#0f172a' }}>{u.name} {u.code ? <span style={{ fontSize: '0.78rem', color: '#64748b' }}>({u.code})</span> : null}</div>
                      <div style={{ fontSize: '0.78rem', color: '#64748b' }}>ID: {u.id_token} · Mode: {u.milk_mode.toUpperCase()}</div>
                    </div>
                    <StatusBadge tone={u.is_active === false ? 'red' : 'green'}>
                      {u.is_active === false ? 'Paused' : 'Active'}
                    </StatusBadge>
                  </div>

                  {u.is_active === false && u.paused_reason && (
                    <div style={{ fontSize: '0.8rem', background: '#fef2f2', color: '#991b1b', padding: '6px 10px', borderRadius: 6 }}>
                      Paused: {u.paused_reason}
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6, fontSize: '0.82rem', color: '#334155', background: '#f8fafc', padding: 10, borderRadius: 8 }}>
                    <div>Logins: <strong>{u.active_user_count}/{u.user_count}</strong></div>
                    <div>BMCs: <strong>{u.active_bmc_count}/{u.bmc_count}</strong></div>
                    <div>Last Trip: <strong>{u.last_trip_date ? formatDateDDMMYYYY(u.last_trip_date) : '—'}</strong></div>
                    <div>Modules: <strong>{enabledCount}/{UNIT_FEATURES.length} on</strong></div>
                    <div>Portal Sync: <strong>{u.last_sync_status || '—'}</strong></div>
                    <div>Agents: <strong>{u.agent_count}</strong></div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 'auto', paddingTop: 4 }}>
                    {u.is_active === false ? (
                      <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void handleTogglePause(u, true)}>Resume Area</button>
                    ) : (
                      <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => { setPauseTarget(u); setPauseReason(''); }}>Pause Area</button>
                    )}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setFeatureUnit(u); setFeatureDraft({ ...u.features }); }}>Features</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
                      setEditUnit(u);
                      setEditForm({ name: u.name, milk_mode: u.milk_mode, report_title: u.report_title ?? '', report_address: u.report_address ?? '', announcement: u.announcement ?? '' });
                    }}>Settings</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => switchIntoUnit(u)}>Open Area →</button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Add New Area Modal */}
      {showAdd && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowAdd(false)}>
          <form className="modal-card" style={{ maxWidth: 520, width: '100%', padding: 20 }} onSubmit={(e) => void handleCreateUnit(e)} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Onboard New Dairy Unit</h3>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowAdd(false)}>✕</button>
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              <label className="field">Area / Union Name *<input className="field-input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Dindigul Dairy Unit" required /></label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <label className="field">Short Code<input className="field-input" value={newCode} onChange={(e) => setNewCode(e.target.value.toUpperCase())} placeholder="e.g. DGL" maxLength={12} /></label>
                <label className="field">Milk Mode
                  <select className="field-input" value={newMode} onChange={(e) => setNewMode(e.target.value as 'tanker' | 'direct' | 'both')}>
                    <option value="tanker">Tanker</option>
                    <option value="direct">Direct</option>
                    <option value="both">Both</option>
                  </select>
                </label>
              </div>
              <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 10, marginTop: 4, fontSize: '0.82rem', fontWeight: 600, color: '#475569' }}>Optional: Create Initial Admin Login</div>
              <label className="field">Admin Name<input className="field-input" value={newAdminName} onChange={(e) => setNewAdminName(e.target.value)} placeholder="e.g. Dindigul Admin" /></label>
              <label className="field">Admin Login Email<input type="email" className="field-input" value={newAdminEmail} onChange={(e) => setNewAdminEmail(e.target.value)} placeholder="e.g. admin.dindigul@aavin.com" /></label>
              <label className="field">Initial Password (blank = auto-generate)<input className="field-input" value={newAdminPass} onChange={(e) => setNewAdminPass(e.target.value)} placeholder="Optional custom password" /></label>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setShowAdd(false)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create Area'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Feature Toggles Modal */}
      {featureUnit && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setFeatureUnit(null)}>
          <div className="modal-card" style={{ maxWidth: 580, width: '100%', padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Feature Modules — {featureUnit.name}</h3>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFeatureUnit(null)}>✕</button>
            </div>
            <p style={{ fontSize: '0.82rem', color: '#64748b', marginTop: 0 }}>Enable or disable modules for this dairy unit. All features default to enabled.</p>
            <div style={{ display: 'grid', gap: 8, maxHeight: '55dvh', overflowY: 'auto' }}>
              {UNIT_FEATURES.map((f) => (
                <label key={f.key} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: 10, border: '1px solid #e2e8f0', borderRadius: 8, cursor: 'pointer', background: featureDraft[f.key] ? '#f0fdf4' : '#f8fafc' }}>
                  <input
                    type="checkbox"
                    checked={featureDraft[f.key] !== false}
                    onChange={(e) => setFeatureDraft((cur) => ({ ...cur, [f.key]: e.target.checked }))}
                    style={{ marginTop: 3 }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{f.label}</div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b' }}>{f.description}</div>
                  </div>
                </label>
              ))}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setFeatureUnit(null)}>Cancel</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void saveFeatures()}>{busy ? 'Saving…' : 'Save Features'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Unit Settings & Branding Modal */}
      {editUnit && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setEditUnit(null)}>
          <form className="modal-card" style={{ maxWidth: 520, width: '100%', padding: 20 }} onSubmit={(e) => void saveBranding(e)} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Settings — {editUnit.name}</h3>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditUnit(null)}>✕</button>
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              <label className="field">Unit Name<input className="field-input" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} required /></label>
              <label className="field">Milk Mode
                <select className="field-input" value={editForm.milk_mode} onChange={(e) => setEditForm({ ...editForm, milk_mode: e.target.value as 'tanker' | 'direct' | 'both' })}>
                  <option value="tanker">Tanker</option>
                  <option value="direct">Direct</option>
                  <option value="both">Both</option>
                </select>
              </label>
              <label className="field">PDF / Gate Pass Title<input className="field-input" value={editForm.report_title} onChange={(e) => setEditForm({ ...editForm, report_title: e.target.value })} /></label>
              <label className="field">PDF / Gate Pass Address<input className="field-input" value={editForm.report_address} onChange={(e) => setEditForm({ ...editForm, report_address: e.target.value })} /></label>
              <label className="field">Unit Announcement Banner<input className="field-input" value={editForm.announcement} onChange={(e) => setEditForm({ ...editForm, announcement: e.target.value })} placeholder="Optional notice shown to this unit's users" /></label>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditUnit(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save Settings'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Pause Confirmation Modal */}
      {pauseTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setPauseTarget(null)}>
          <div className="modal-card" style={{ maxWidth: 460, width: '100%', padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>Pause {pauseTarget.name}?</h3>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPauseTarget(null)}>✕</button>
            </div>
            <p className="modal-body-text" style={{ marginBottom: 12 }}>All logins in this dairy unit will be blocked immediately until you resume the area.</p>
            <label className="field">
              Reason shown to users (optional)
              <input className="field-input" value={pauseReason} onChange={(e) => setPauseReason(e.target.value)} placeholder="e.g. Service temporarily paused by Azhizen." />
            </label>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setPauseTarget(null)}>Cancel</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void handleTogglePause(pauseTarget, false, pauseReason)}>{busy ? 'Pausing…' : 'Pause Area'}</button>
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}
