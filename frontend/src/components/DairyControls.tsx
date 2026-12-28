import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { UNIT_FEATURES } from '../lib/unitFeatures';
import type { UnitFeatureKey } from '../lib/unitFeatures';
import { ConfirmDialog } from './UiPrimitives';

interface Control { id: string; is_active: boolean; paused_reason: string | null; announcement: string | null; features: Record<UnitFeatureKey, boolean> }

/** Pause/resume, modules and banner message of one dairy. */
export default function DairyControls({ dairy, onClose }: { dairy: { id: string; name: string }; onClose: () => void }) {
  const [control, setControl] = useState<Control | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    api.get<{ units: Control[] }>('/super/controls')
      .then((r) => setControl(r.data.units.find((u) => u.id === String(dairy.id)) ?? null))
      .catch((err) => setError(getApiErrorMessage(err, 'Could not load the controls.')));
  }, [dairy.id]);

  const send = async (body: Partial<Control>) => {
    setSaving(true);
    setError('');
    try {
      setControl((await api.patch<Control>(`/super/controls/${dairy.id}`, body)).data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save.'));
    } finally {
      setSaving(false);
    }
  };

  const togglePause = () => {
    if (!control) return;
    if (control.is_active && !confirming) { setConfirming(true); return; }
    setConfirming(false);
    void send({ is_active: !control.is_active, paused_reason: control.paused_reason });
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (control) void send({ features: control.features, announcement: control.announcement ?? '' });
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={save}>
        <h3 className="modal-title">Controls — {dairy.name}</h3>
        {error && <div className="alert alert-error">{error}</div>}
        {control && (
          <div className="entry-form" style={{ marginTop: '0.75rem' }}>
            <div className="form-group">
              <label>{control.is_active ? 'Reason shown to users when paused' : 'Paused — reason shown to users'}</label>
              <input value={control.paused_reason ?? ''} readOnly={!control.is_active} onChange={(e) => setControl({ ...control, paused_reason: e.target.value })} />
            </div>
            <button type="button" className="btn-secondary" disabled={saving} onClick={togglePause}>{control.is_active ? 'Pause dairy' : 'Resume dairy'}</button>
            <div className="form-group">
              <label>Announcement banner</label>
              <input value={control.announcement ?? ''} maxLength={300} onChange={(e) => setControl({ ...control, announcement: e.target.value })} />
            </div>
            {UNIT_FEATURES.map((f) => (
              <label key={f.key} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <input type="checkbox" checked={control.features[f.key]} onChange={(e) => setControl({ ...control, features: { ...control.features, [f.key]: e.target.checked } })} />
                <span><strong>{f.label}</strong><br /><small>{f.description}</small></span>
              </label>
            ))}
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          <button type="submit" className="btn-primary" style={{ width: 'auto' }} disabled={saving || !control}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
      <ConfirmDialog open={confirming} danger zIndex={1100} title={`Pause ${dairy.name}?`} message="All its logins are blocked until you resume it." confirmLabel="Pause" onConfirm={togglePause} onCancel={() => setConfirming(false)} />
    </div>
  );
}
