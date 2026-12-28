import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { UNIT_FEATURES, normalizeUnitFeatures } from '../lib/unitFeatures';
import type { UnitFeatureKey } from '../lib/unitFeatures';
import { formatDateTimeDDMMYYYY } from '../lib/format';

interface Control {
  id: string; name: string; is_active: boolean; paused_reason: string | null; paused_until?: string | null;
  announcement: string | null; announcement_until?: string | null; portal_union_code?: string | null;
  features: Record<UnitFeatureKey, boolean>;
}

/** Pause/resume, modules, portal code and banner message of one dairy. */
export default function DairyControls({ dairy, onClose }: { dairy: { id: string; name: string; users: number }; onClose: () => void }) {
  const [control, setControl] = useState<Control | null>(null);
  const [others, setOthers] = useState<Control[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [pausing, setPausing] = useState<{ reason: string; until: string; typed: string } | null>(null);

  useEffect(() => {
    api.get<{ units: Control[] }>('/super/controls')
      .then((r) => {
        setControl(r.data.units.find((u) => u.id === String(dairy.id)) ?? null);
        setOthers(r.data.units.filter((u) => u.id !== String(dairy.id)));
      })
      .catch((err) => setError(getApiErrorMessage(err, 'Could not load the controls.')));
  }, [dairy.id]);

  const send = async (body: Record<string, unknown>) => {
    setSaving(true);
    setError('');
    setNote('');
    try {
      setControl((await api.patch<Control>(`/super/controls/${dairy.id}`, body)).data);
      setPausing(null);
      setNote('Saved.');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save.'));
    } finally {
      setSaving(false);
    }
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!control) return;
    void send({
      features: control.features, announcement: control.announcement ?? '', announcement_until: control.announcement_until ?? null,
      ...(control.portal_union_code !== undefined ? { portal_union_code: control.portal_union_code ?? '' } : {}),
    });
  };
  const setAll = (on: boolean) => control && setControl({ ...control, features: normalizeUnitFeatures(Object.fromEntries(UNIT_FEATURES.map((f) => [f.key, on]))) });
  const copyFrom = (id: string) => {
    const from = others.find((u) => u.id === id);
    if (control && from) setControl({ ...control, features: { ...from.features } });
  };
  const pause = () => {
    if (!pausing) return;
    // the time is typed in the browser's own zone
    void send({ is_active: false, paused_reason: pausing.reason, paused_until: pausing.until ? new Date(pausing.until).toISOString() : null });
  };
  const canPause = !!pausing && !!pausing.reason.trim() && pausing.typed.trim() === dairy.name;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={save} style={{ maxHeight: '90vh', overflowY: 'auto' }}>
        <h3 className="modal-title">Controls — {dairy.name}</h3>
        {error && <div className="alert alert-error">{error}</div>}
        {note && <div className="alert view-banner" role="status">{note}</div>}
        {control && (
          <div className="entry-form" style={{ marginTop: '0.75rem' }}>
            {!control.is_active && (
              <>
                <p style={{ margin: 0 }}>Paused{control.paused_reason ? `: ${control.paused_reason}` : ''}{control.paused_until ? ` — resumes ${formatDateTimeDDMMYYYY(control.paused_until)}` : ''}</p>
                <button type="button" className="btn-secondary" disabled={saving} onClick={() => void send({ is_active: true })}>Resume dairy</button>
              </>
            )}
            {control.is_active && !pausing && <button type="button" className="btn-secondary" onClick={() => setPausing({ reason: '', until: '', typed: '' })}>Pause dairy…</button>}
            {pausing && (
              <>
                <p style={{ margin: 0, color: 'var(--danger)' }}>Pausing blocks all {dairy.users} active login(s) of this dairy.</p>
                <div className="form-group"><label>Reason shown to users *</label><input value={pausing.reason} maxLength={300} onChange={(e) => setPausing({ ...pausing, reason: e.target.value })} /></div>
                <div className="form-group"><label>Resume automatically at (optional)</label><input type="datetime-local" value={pausing.until} onChange={(e) => setPausing({ ...pausing, until: e.target.value })} /></div>
                <div className="form-group"><label>Type the dairy name to confirm: {dairy.name}</label><input value={pausing.typed} onChange={(e) => setPausing({ ...pausing, typed: e.target.value })} /></div>
                <span style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn-secondary" onClick={() => setPausing(null)}>Cancel</button>
                  <button type="button" className="btn-primary" style={{ width: 'auto' }} disabled={!canPause || saving} onClick={pause}>Pause</button>
                </span>
              </>
            )}
            <div className="form-group">
              <label>Announcement banner</label>
              <input value={control.announcement ?? ''} maxLength={300} onChange={(e) => setControl({ ...control, announcement: e.target.value })} />
              {control.announcement && control.announcement_until && Date.parse(control.announcement_until) > Date.now() && <small>Removed automatically {formatDateTimeDDMMYYYY(control.announcement_until)}</small>}
            </div>
            {control.portal_union_code !== undefined && (
              <div className="form-group">
                <label>Portal union code (milk sync)</label>
                <input value={control.portal_union_code ?? ''} maxLength={10} onChange={(e) => setControl({ ...control, portal_union_code: e.target.value.toUpperCase() })} />
              </div>
            )}
            <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <strong>Modules</strong>
              <button type="button" className="btn-secondary btn-sm" onClick={() => setAll(true)}>Enable all</button>
              <button type="button" className="btn-secondary btn-sm" onClick={() => setAll(false)}>Disable all</button>
              <select value="" onChange={(e) => copyFrom(e.target.value)} aria-label="Copy module settings from">
                <option value="">Copy from…</option>
                {others.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </span>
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
    </div>
  );
}
