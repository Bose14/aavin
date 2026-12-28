import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { UNIT_FEATURES } from '../lib/unitFeatures';
import type { UnitFeatureKey } from '../lib/unitFeatures';

interface Unit { id: string; name: string; features: Record<UnitFeatureKey, boolean> }

/** Modules left off by "Procurement only". */
const PLANT_ONLY: UnitFeatureKey[] = ['production', 'vehicle_trips'];
const FIELDS = [['name', 'Dairy name *'], ['short_code', 'Short code'], ['report_title', 'Report heading'], ['report_address', 'Report address'], ['portal_union_code', 'Portal union code (milk sync)']] as const;
const ADMIN = [['full_name', 'Admin full name'], ['email', 'Admin email'], ['phone', 'Admin mobile number']] as const;
type Form = Record<(typeof FIELDS)[number][0] | (typeof ADMIN)[number][0] | 'preset', string>;

/** A new dairy in one step: details, modules, portal code and (optionally) its first admin. */
export default function NewDairyDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState<Form>({ name: '', short_code: '', report_title: '', report_address: '', portal_union_code: '', full_name: '', email: '', phone: '', preset: 'full' });
  const [units, setUnits] = useState<Unit[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ email?: string; password?: string; problems: string[] } | null>(null);

  useEffect(() => { api.get<{ units: Unit[] }>('/super/controls').then((r) => setUnits(r.data.units), () => undefined); }, []);

  const features = () => {
    if (form.preset === 'full') return null;
    if (form.preset === 'procurement') return Object.fromEntries(UNIT_FEATURES.map((f) => [f.key, !PLANT_ONLY.includes(f.key)]));
    return units.find((u) => u.id === form.preset)?.features ?? null;
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const wantsAdmin = !!(form.full_name.trim() || form.email.trim());
    if (wantsAdmin && !(form.full_name.trim() && form.email.trim())) { setError('For the admin login, enter both the name and the email.'); return; }
    setSaving(true);
    setError('');
    let id = '';
    try {
      const body = { name: form.name, short_code: form.short_code, report_title: form.report_title, report_address: form.report_address };
      id = String((await api.post<{ id: number }>('/super/dairies', body)).data.id);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not create the dairy.'));
      setSaving(false);
      return;
    }
    // the dairy exists now: a later step that fails is reported, and can be finished from its row
    const result: { email?: string; password?: string; problems: string[] } = { problems: [] };
    const modules = features();
    const code = form.portal_union_code.trim();
    if (modules || code) {
      await api.patch(`/super/controls/${id}`, { ...(modules ? { features: modules } : {}), ...(code ? { portal_union_code: code } : {}) })
        .catch((err) => result.problems.push(`Modules / portal code: ${getApiErrorMessage(err, 'not saved')}`));
    }
    if (wantsAdmin) {
      await api.post<{ email: string; temp_password: string }>(`/super/dairies/${id}/admin`, { full_name: form.full_name, email: form.email, phone: form.phone })
        .then((r) => { result.email = r.data.email; result.password = r.data.temp_password; })
        .catch((err) => result.problems.push(`Admin login: ${getApiErrorMessage(err, 'not created')}`));
    }
    setSaving(false);
    setDone(result);
    onCreated();
  };

  const input = ([key, label]: readonly [keyof Form, string]) => (
    <div className="form-group" key={key}>
      <label>{label}</label>
      <input value={form[key]} type={key === 'email' ? 'email' : 'text'} required={label.endsWith('*')} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </div>
  );

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={(e) => void create(e)} style={{ maxHeight: '90vh', overflowY: 'auto' }}>
        <h3 className="modal-title">{done ? 'Dairy created' : 'New dairy'}</h3>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="entry-form" style={{ marginTop: '0.75rem' }}>
          {!done && (
            <>
              {FIELDS.map(input)}
              <div className="form-group">
                <label>Modules</label>
                <select value={form.preset} onChange={(e) => setForm({ ...form, preset: e.target.value })}>
                  <option value="full">Full plant (everything on)</option>
                  <option value="procurement">Procurement only (no production or marketing vehicles)</option>
                  {units.map((u) => <option key={u.id} value={u.id}>Copy from {u.name}</option>)}
                </select>
              </div>
              <p style={{ margin: 0 }}><strong>First admin</strong> (optional)</p>
              {ADMIN.map(input)}
            </>
          )}
          {done?.problems.map((p) => <div key={p} className="alert alert-error">{p}</div>)}
          {done?.password && (
            <>
              <p style={{ margin: 0 }}>The password is shown only now and must be changed at first sign in.</p>
              <div className="form-group"><label>Email</label><input readOnly value={done.email} /></div>
              <div className="form-group"><label>Temporary password</label><input readOnly value={done.password} /></div>
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>{done ? 'Done' : 'Cancel'}</button>
          {!done && <button type="submit" className="btn-primary" style={{ width: 'auto' }} disabled={saving}>{saving ? 'Creating…' : 'Create dairy'}</button>}
        </div>
      </form>
    </div>
  );
}
