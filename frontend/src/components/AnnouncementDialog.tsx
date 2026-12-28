import { useState } from 'react';
import type { FormEvent } from 'react';
import api, { getApiErrorMessage } from '../lib/api';

/** One banner for the chosen dairies, with an optional end time and a preview. */
export default function AnnouncementDialog({ dairies, onClose, onSent }: { dairies: Array<{ id: string; name: string }>; onClose: () => void; onSent: (note: string) => void }) {
  const [message, setMessage] = useState('');
  const [until, setUntil] = useState('');
  const [chosen, setChosen] = useState(() => new Set(dairies.map((d) => String(d.id))));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggle = (id: string) => setChosen((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/super/announcement', { message, dairy_ids: [...chosen], until: until ? new Date(until).toISOString() : null });
      onSent(message.trim() ? `Announcement sent to ${chosen.size} dairies.` : `Announcement cleared for ${chosen.size} dairies.`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save the announcement.'));
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={(e) => void send(e)} style={{ maxHeight: '90vh', overflowY: 'auto' }}>
        <h3 className="modal-title">Announcement</h3>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="entry-form" style={{ marginTop: '0.75rem' }}>
          <div className="form-group"><label>Message (leave empty to clear the banner)</label><input value={message} maxLength={300} onChange={(e) => setMessage(e.target.value)} /></div>
          <div className="form-group"><label>Remove automatically at (optional)</label><input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} /></div>
          <p style={{ margin: 0 }}><strong>Send to</strong></p>
          {dairies.map((d) => (
            <label key={d.id} style={{ display: 'flex', gap: 8 }}>
              <input type="checkbox" checked={chosen.has(String(d.id))} onChange={() => toggle(String(d.id))} />{d.name}
            </label>
          ))}
          {message.trim() && <div className="alert view-banner"><span><strong>Announcement:</strong> {message}</span></div>}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" style={{ width: 'auto' }} disabled={saving || !chosen.size}>{saving ? 'Saving…' : message.trim() ? 'Send' : 'Clear banner'}</button>
        </div>
      </form>
    </div>
  );
}
