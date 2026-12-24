import { useMemo, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { ddmmyyyy } from '../lib/format';

interface ReceivedCell { cell_key: string; quantity_litres: number; fat_pct: number | null; snf_pct: number | null; cob: string | null; temperature: number | null; mbrt: string | null; seal_no: string | null }
export interface AckTransfer {
  id: number; transfer_date: string; vehicle_number: string; dc_number: string | null; destination_name: string; destination_code: string; product_name: string; unit: string;
  sent_qty: number; status: 'in_transit' | 'received' | 'rejected'; received_at: string | null; received_qty: number | null; received_fat_pct: number | null; received_snf_pct: number | null;
  received_gross_kg: number | null; received_tare_kg: number | null; received_ref: string | null; remarks?: string | null;
  cells?: Array<{ cell_key: string; quantity_litres: number; fat_pct: number | null; snf_pct: number | null }> | null;
  received_cells?: ReceivedCell[] | null;
}
interface Row { cell: string; qty: string; fat: string; snf: string; cob: string; temp: string; mbrt: string; seal: string }

const CELLS = ['FC', 'MC', 'BC'];
const CELL_LABEL: Record<string, string> = { FC: 'Front (FC)', MC: 'Middle (MC)', BC: 'Rear (RC)' };
const str = (v: unknown) => (v == null ? '' : String(v));
const blank = (cell: string): Row => ({ cell, qty: '', fat: '', snf: '', cob: 'Negative', temp: '', mbrt: '', seal: '' });
/** datetime-local value in IST */
const toLocal = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 16);

/** The saved acknowledgement, else one empty line per compartment that was dispatched. */
function startRows(t: AckTransfer): Row[] {
  if (t.received_cells?.length) {
    return t.received_cells.map((c) => ({ cell: c.cell_key, qty: str(c.quantity_litres), fat: str(c.fat_pct), snf: str(c.snf_pct), cob: c.cob ?? '', temp: str(c.temperature), mbrt: str(c.mbrt), seal: str(c.seal_no) }));
  }
  // acknowledged earlier as totals only: shown as one line
  if (t.received_qty != null) return [{ ...blank(t.cells?.[0]?.cell_key ?? 'FC'), cob: '', qty: str(t.received_qty), fat: str(t.received_fat_pct), snf: str(t.received_snf_pct) }];
  return t.cells?.length ? t.cells.map((c) => blank(c.cell_key)) : [blank('FC')];
}

/** What the other dairy reports back for a dispatch, compartment by compartment. */
export default function TransferAckModal({ transfer: t, onClose, onSaved }: { transfer: AckTransfer; onClose: () => void; onSaved: () => void }) {
  const [rows, setRows] = useState<Row[]>(() => startRows(t));
  const [f, setF] = useState<Record<string, string>>(() => ({
    status: t.status === 'rejected' ? 'rejected' : 'received', received_at: toLocal(t.received_at ?? new Date().toISOString()),
    received_gross_kg: str(t.received_gross_kg), received_tare_kg: str(t.received_tare_kg), received_ref: str(t.received_ref), remarks: str(t.remarks),
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const sent = (cell: string) => t.cells?.find((c) => c.cell_key === cell);

  const totals = useMemo(() => {
    let qty = 0; let fat = 0; let fb = 0; let snf = 0; let sb = 0;
    for (const r of rows) {
      const q = Number(r.qty);
      if (!Number.isFinite(q) || q <= 0) continue;
      qty += q;
      if (r.fat !== '') { fat += q * Number(r.fat); fb += q; }
      if (r.snf !== '') { snf += q * Number(r.snf); sb += q; }
    }
    return { qty, fat: fb ? fat / fb : null, snf: sb ? snf / sb : null };
  }, [rows]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const used = rows.filter((r) => Number(r.qty) > 0);
    if (f.status === 'received' && used.length === 0) { setError('Enter the quantity received in at least one compartment.'); return; }
    setSaving(true);
    try {
      await api.post(`/transfers/${t.id}/receipt`, {
        ...f,
        received_at: f.received_at ? new Date(`${f.received_at}:00+05:30`).toISOString() : '',
        received_cells: used.map((r) => ({ cell_key: r.cell, quantity_litres: r.qty, fat_pct: r.fat, snf_pct: r.snf, cob: r.cob, temperature: r.temp, mbrt: r.mbrt, seal_no: r.seal })),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save the acknowledgement.'));
    } finally {
      setSaving(false);
    }
  };

  const num = (i: number, key: 'qty' | 'fat' | 'snf' | 'temp', max?: number) => (
    <input className="rf-input" type="number" min="0" max={max} step="0.01" value={rows[i][key]} onChange={(e) => setRow(i, { [key]: e.target.value })} aria-label={`${key} ${rows[i].cell}`} />
  );
  const free = CELLS.find((c) => !rows.some((r) => r.cell === c));

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal-card" style={{ maxWidth: 1180, width: '95%', maxHeight: '90vh', overflowY: 'auto' }} onSubmit={submit}>
        <h3 className="modal-title">Acknowledgement from {t.destination_name || t.destination_code}</h3>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 10px' }}>
          DC {t.dc_number ?? '—'} · {t.vehicle_number} · {ddmmyyyy(t.transfer_date)} · sent {t.sent_qty.toLocaleString('en-IN')} {t.unit} of {t.product_name}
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
            <thead><tr>
              {['Compartment', `Sent (${t.unit})`, 'Sent Fat / SNF', `Received (${t.unit})`, 'Fat %', 'SNF %', 'COB', 'Temp °C', 'MBRT', 'Seal no', ''].map((h) => <th key={h} className="l">{h}</th>)}
            </tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.cell}>
                  <td><select className="rf-input" value={r.cell} onChange={(e) => setRow(i, { cell: e.target.value })}>{CELLS.map((c) => <option key={c} value={c} disabled={c !== r.cell && rows.some((x) => x.cell === c)}>{CELL_LABEL[c]}</option>)}</select></td>
                  <td>{sent(r.cell)?.quantity_litres.toLocaleString('en-IN') ?? '—'}</td>
                  <td>{sent(r.cell) ? `${sent(r.cell)?.fat_pct ?? '—'} / ${sent(r.cell)?.snf_pct ?? '—'}` : '—'}</td>
                  <td>{num(i, 'qty')}</td>
                  <td>{num(i, 'fat', 15)}</td>
                  <td>{num(i, 'snf', 15)}</td>
                  <td><select className="rf-input" value={r.cob} onChange={(e) => setRow(i, { cob: e.target.value })}><option value="">—</option><option>Negative</option><option>Positive</option></select></td>
                  <td>{num(i, 'temp', 100)}</td>
                  <td><input className="rf-input" value={r.mbrt} onChange={(e) => setRow(i, { mbrt: e.target.value })} aria-label={`MBRT ${r.cell}`} /></td>
                  <td><input className="rf-input" value={r.seal} onChange={(e) => setRow(i, { seal: e.target.value })} aria-label={`Seal ${r.cell}`} /></td>
                  <td>{rows.length > 1 && <button type="button" className="btn-secondary btn-sm" onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))} aria-label="Remove compartment">✕</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {free && <button type="button" className="btn-secondary btn-sm" style={{ marginTop: 6 }} onClick={() => setRows((rs) => [...rs, blank(free)])}>+ Add compartment</button>}
        <p style={{ fontSize: '0.88rem', margin: '10px 0' }}>
          <strong>Total received:</strong> {totals.qty.toLocaleString('en-IN')} {t.unit} · <strong>Fat:</strong> {totals.fat != null ? totals.fat.toFixed(2) : '—'} % · <strong>SNF:</strong> {totals.snf != null ? totals.snf.toFixed(2) : '—'} %
        </p>
        <label className="rf-field">Remarks<input className="rf-input" value={f.remarks} onChange={(e) => set('remarks', e.target.value)} /></label>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="btn-primary" style={{ width: 'auto' }} disabled={saving}>{saving ? 'Saving…' : 'Save receipt'}</button>
        </div>
      </form>
    </div>
  );
}
