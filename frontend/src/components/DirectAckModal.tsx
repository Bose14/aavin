import { useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { ddmmyyyy } from '../lib/format';
import type { DirectDispatch } from '../lib/directDispatch';

const CELL_LABEL: Record<string, string> = { FC: 'Front (FC)', MC: 'Middle (MC)', BC: 'Rear (RC)' };
const str = (v: unknown) => (v == null ? '' : String(v));
/** datetime-local value in IST */
const toLocal = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 16);

/** What the other union reports back, line by line as the BMCs loaded the tanker. */
export default function DirectAckModal({ dispatch: d, onClose, onSaved }: { dispatch: DirectDispatch; onClose: () => void; onSaved: () => void }) {
  const [rows, setRows] = useState(() => d.lines.map((l) => {
    const got = d.receipt?.cells.find((c) => c.bmc_id === l.bmc_id && c.dc_number === l.dc_number && c.cell_key === l.cell_key);
    return { qty: str(got?.quantity_litres), fat: str(got?.fat_pct), snf: str(got?.snf_pct) };
  }));
  const [f, setF] = useState<Record<string, string>>(() => ({
    status: d.status === 'rejected' ? 'rejected' : 'received', received_at: toLocal(d.receipt?.received_at ?? new Date().toISOString()),
    received_ref: str(d.receipt?.received_ref), received_gross_kg: str(d.receipt?.received_gross_kg), received_tare_kg: str(d.receipt?.received_tare_kg), remarks: str(d.receipt?.remarks),
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const setRow = (i: number, key: 'qty' | 'fat' | 'snf', v: string) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, [key]: v } : r)));
  const accepted = f.status === 'received';
  const total = rows.reduce((s, r) => s + (Number(r.qty) || 0), 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await api.post(`/transfers/bmc-direct/${d.id}/receipt`, {
        ...f,
        received_at: f.received_at ? new Date(`${f.received_at}:00+05:30`).toISOString() : '',
        cells: d.lines.map((l, i) => ({ bmc_id: l.bmc_id, dc_number: l.dc_number, cell_key: l.cell_key, quantity_litres: rows[i].qty, fat_pct: rows[i].fat, snf_pct: rows[i].snf })),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save the acknowledgement.'));
    } finally {
      setSaving(false);
    }
  };

  const num = (i: number, key: 'qty' | 'fat' | 'snf', max?: number) => (
    <input className="rf-input" type="number" min="0" max={max} step="0.01" required={accepted} disabled={!accepted} value={rows[i][key]}
      onChange={(e) => setRow(i, key, e.target.value)} aria-label={`${key} ${i + 1}`} />
  );

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal-card" style={{ maxWidth: 980, width: '95%', maxHeight: '90vh', overflowY: 'auto' }} onSubmit={submit}>
        <h3 className="modal-title">Acknowledgement from {d.destination}</h3>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 10px' }}>
          DC {d.dc_numbers} · {d.vehicle_number} · {ddmmyyyy(d.trip_date)} · sent {d.sent_qty.toLocaleString('en-IN')} L
        </p>
        {error && <p style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{error}</p>}
        <div className="rf-bar">
          <label className="rf-field">Outcome<select className="rf-input" value={f.status} onChange={(e) => set('status', e.target.value)}><option value="received">Accepted</option><option value="rejected">Rejected</option></select></label>
          <label className="rf-field">Received at<input className="rf-input" type="datetime-local" value={f.received_at} onChange={(e) => set('received_at', e.target.value)} /></label>
          <label className="rf-field">Their reference / challan no<input className="rf-input" value={f.received_ref} onChange={(e) => set('received_ref', e.target.value)} /></label>
          <label className="rf-field">Gross weight (kg)<input className="rf-input" inputMode="decimal" value={f.received_gross_kg} onChange={(e) => set('received_gross_kg', e.target.value)} /></label>
          <label className="rf-field">Tare weight (kg)<input className="rf-input" inputMode="decimal" value={f.received_tare_kg} onChange={(e) => set('received_tare_kg', e.target.value)} /></label>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-grid data-grid--tight">
            <thead><tr>{['BMC', 'Compartment', 'Sent (L)', 'Sent Fat / SNF', 'Received (L)', 'Fat %', 'SNF %'].map((h) => <th key={h} className="l">{h}</th>)}</tr></thead>
            <tbody>
              {d.lines.map((l, i) => (
                <tr key={`${l.bmc_id}-${l.dc_number}-${l.cell_key}`}>
                  <td>{l.bmc_name}</td>
                  <td>{CELL_LABEL[l.cell_key] ?? l.cell_key}</td>
                  <td>{l.quantity_litres.toLocaleString('en-IN')}</td>
                  <td>{l.fat_pct ?? '—'} / {l.snf_pct ?? '—'}</td>
                  <td>{num(i, 'qty')}</td>
                  <td>{num(i, 'fat', 15)}</td>
                  <td>{num(i, 'snf', 15)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {accepted && <p style={{ fontSize: '0.88rem', margin: '10px 0' }}><strong>Total received:</strong> {total.toLocaleString('en-IN')} L</p>}
        <label className="rf-field">Remarks<input className="rf-input" value={f.remarks} onChange={(e) => set('remarks', e.target.value)} /></label>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="btn-primary" style={{ width: 'auto' }} disabled={saving}>{saving ? 'Saving…' : 'Save receipt'}</button>
        </div>
      </form>
    </div>
  );
}
