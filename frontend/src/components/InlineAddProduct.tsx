import { useState } from 'react';
import { createPortal } from 'react-dom';
import api, { getApiErrorMessage } from '../lib/api';

export interface NewProduct { id: number; code: string; name: string; unit: string }

/** A small "+ Create new product" link for the dispatch form, so a missing product can be added without leaving it (admin only). */
export default function InlineAddProduct({ onCreated }: { onCreated: (p: NewProduct) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [unit, setUnit] = useState('L');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const close = () => { setOpen(false); setName(''); setCode(''); setUnit('L'); setError(''); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation(); // the dialog sits inside the dispatch form: do not submit that too
    setError('');
    setSaving(true);
    try {
      const r = await api.post<{ id: number; code: string }>('/mfg/products', { name, code, unit, kind: unit === 'Nos' ? 'finished' : 'ingredient' });
      onCreated({ id: r.data.id, code: r.data.code, name: name.trim(), unit });
      close();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not add the product.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        style={{ background: 'none', border: 'none', padding: 0, color: 'var(--primary)', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}>
        + Create new product
      </button>
      {open && createPortal(
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 10050, padding: '1rem' }}>
          <form onSubmit={save} style={{ margin: 'auto', width: '100%', maxWidth: 380, background: '#fff', borderRadius: 8, padding: '1rem 1.25rem', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)' }}>
            <div style={{ fontWeight: 800, marginBottom: 10 }}>Create new product</div>
            {error && <div style={{ background: '#fee2e2', color: '#991b1b', padding: '6px 10px', borderRadius: 4, fontSize: '0.85rem', marginBottom: 8 }}>{error}</div>}
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 3 }}>Product name *</label>
            <input className="field-input" value={name} onChange={(e) => setName(e.target.value)} required autoFocus maxLength={80} />
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, margin: '8px 0 3px' }}>Code (optional)</label>
            <input className="field-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={30} placeholder="Made from the name" />
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, margin: '8px 0 3px' }}>Counted in</label>
            <select className="field-input" value={unit} onChange={(e) => setUnit(e.target.value)}><option value="L">Litres</option><option value="Kg">KG</option><option value="Nos">Nos</option></select>
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <button type="submit" className="btn-primary" disabled={saving} style={{ width: 'auto', padding: '6px 20px' }}>{saving ? 'Saving…' : 'Create'}</button>
              <button type="button" className="btn-secondary" onClick={close} style={{ width: 'auto' }}>Cancel</button>
            </div>
          </form>
        </div>,
        document.body,
      )}
    </>
  );
}
