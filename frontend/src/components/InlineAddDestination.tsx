import { useState } from 'react';
import { createPortal } from 'react-dom';
import api, { getApiErrorMessage } from '../lib/api';

export interface NewDestination { id: string; code: string; name: string }

/** A small "+ Create new destination" link for forms that pick a destination, so a missing one can be added without leaving the form (admin only). */
export default function InlineAddDestination({ onCreated }: { onCreated: (d: NewDestination) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const close = () => { setOpen(false); setName(''); setCode(''); setError(''); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation(); // the dialog sits inside the dispatch form: do not submit that too
    setError('');
    setSaving(true);
    try {
      const r = await api.post<NewDestination>('/tanker/destinations', { name, code });
      onCreated(r.data);
      close();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not add the destination.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        style={{ background: 'none', border: 'none', padding: 0, color: 'var(--primary)', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}>
        + Create new destination
      </button>
      {open && createPortal(
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 10050, padding: '1rem' }}>
          <form onSubmit={save} style={{ margin: 'auto', width: '100%', maxWidth: 380, background: '#fff', borderRadius: 8, padding: '1rem 1.25rem', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)' }}>
            <div style={{ fontWeight: 800, marginBottom: 10 }}>Create new destination</div>
            {error && <div style={{ background: '#fee2e2', color: '#991b1b', padding: '6px 10px', borderRadius: 4, fontSize: '0.85rem', marginBottom: 8 }}>{error}</div>}
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 3 }}>Name *</label>
            <input className="field-input" value={name} onChange={(e) => setName(e.target.value)} required autoFocus placeholder="e.g. Namakkal Dairy" />
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, margin: '8px 0 3px' }}>Code * (2 to 10 letters or digits)</label>
            <input className="field-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required maxLength={10} placeholder="e.g. ND" />
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <button type="submit" className="btn-primary" disabled={saving} style={{ width: 'auto', padding: '6px 20px' }}>{saving ? 'Saving…' : 'Add'}</button>
              <button type="button" className="btn-secondary" onClick={close} style={{ width: 'auto' }}>Cancel</button>
            </div>
          </form>
        </div>,
        document.body,
      )}
    </>
  );
}
