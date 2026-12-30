import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { clock12Now, clock24, formatDateTimeDDMMYYYY, getLocalTodayIso, mobile10 } from '../lib/format';
import { ErrorBanner } from './UiPrimitives';
import { FormRow } from './FormKit';
import { TripModal } from './VehicleStepDialog';
import type { Trip } from './VehicleStepDialog';

type Section = 'entry' | 'weights' | 'out';
interface When { date: string; time: string; ampm: 'AM' | 'PM' }
/** A stored time as the date and 12-hour time boxes show it. */
const whenOf = (iso: string | null): When => {
  const d = iso ? new Date(iso) : new Date();
  return { date: getLocalTodayIso(d), ...clock12Now(d) };
};

function WhenRows({ label, value, onChange }: { label: string; value: When; onChange: (w: When) => void }) {
  return (
    <>
      <FormRow label={`${label} Date`}><input type="date" className="field-input" style={{ width: 170 }} value={value.date} max={getLocalTodayIso()} onChange={(e) => onChange({ ...value, date: e.target.value })} required /></FormRow>
      <FormRow label={`${label} Time [12 hour]`}>
        <input className="field-input" style={{ width: 90 }} value={value.time} onChange={(e) => onChange({ ...value, time: e.target.value })} maxLength={5} required />
        <select className="field-input" style={{ width: 80 }} value={value.ampm} onChange={(e) => onChange({ ...value, ampm: e.target.value as 'AM' | 'PM' })}><option>AM</option><option>PM</option></select>
      </FormRow>
    </>
  );
}

/** Corrects a step that is already done: entry details, weights, vehicle out. Loading opens in the loading dialog. */
export default function VehicleEditDialog({ trip, canEditWeights, onEditLoading, onClose, onDone }: { trip: Trip; canEditWeights: boolean; onEditLoading: () => void; onClose: () => void; onDone: () => void }) {
  const [section, setSection] = useState<Section>('entry');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ entry_date: trip.entry_date, vehicle_no: trip.vehicle_no, driver: trip.driver ?? '', driver_phone: trip.driver_phone ?? '', party: trip.party ?? '', purpose: trip.purpose ?? '' });
  const [tare, setTare] = useState({ kg: String(trip.tare_kg ?? ''), ...whenOf(trip.tare_at) });
  const [gross, setGross] = useState({ kg: String(trip.gross_kg ?? ''), ...whenOf(trip.gross_at) });
  const [reason, setReason] = useState(trip.reason ?? '');
  const [out, setOut] = useState(() => whenOf(trip.out_at));
  const loaded = ['production_done', 'second_weighed', 'out'].includes(trip.stage);
  const weighed = canEditWeights && (trip.tare_kg != null || trip.gross_kg != null);
  const at = (w: When) => { const time = clock24(w.time, w.ampm); if (!time) throw new Error('Enter the time as HH:MM (12 hour) and choose AM or PM.'); return { date: w.date, time }; };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (section === 'entry') await api.put(`/vehicle-trips/${trip.id}/entry`, f);
      else if (section === 'out') await api.put(`/vehicle-trips/${trip.id}/out`, at(out));
      else await api.put(`/vehicle-trips/${trip.id}/weights`, { reason, tare: trip.tare_kg == null ? undefined : { kg: Number(tare.kg), ...at(tare) }, gross: trip.gross_kg == null ? undefined : { kg: Number(gross.kg), ...at(gross) } });
      onDone(); onClose();
    } catch (err) { setError(err instanceof Error && !('response' in err) ? err.message : getApiErrorMessage(err, 'Could not save.')); } finally { setBusy(false); }
  };
  const tab = (key: Section, label: string) => <button type="button" className={`btn btn-sm ${section === key ? 'btn-primary' : 'btn-secondary'}`} onClick={() => { setSection(key); setError(''); }}>{label}</button>;

  return (
    <TripModal title={`Edit ${trip.trip_no} - ${trip.vehicle_no}`} onClose={onClose} onSubmit={submit}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {tab('entry', 'Vehicle entry')}
        {weighed && tab('weights', 'Weighment')}
        {loaded && <button type="button" className="btn btn-sm btn-secondary" onClick={onEditLoading}>{trip.direction === 'dispatch' ? 'Loading' : 'Receiving'}</button>}
        {trip.stage === 'out' && tab('out', 'Vehicle out')}
      </div>
      {error && <ErrorBanner message={error} />}
      <div className="card" style={{ padding: 16 }}>
        {section === 'entry' && (
          <>
            <FormRow label="Date"><input type="date" className="field-input" style={{ width: 170 }} value={f.entry_date} onChange={(e) => setF({ ...f, entry_date: e.target.value })} required /></FormRow>
            <FormRow label="Vehicle No" required><input className="field-input" style={{ width: 170 }} value={f.vehicle_no} onChange={(e) => setF({ ...f, vehicle_no: e.target.value.toUpperCase() })} required maxLength={20} /></FormRow>
            <FormRow label="Driver"><input className="field-input" style={{ width: 260 }} value={f.driver} onChange={(e) => setF({ ...f, driver: e.target.value })} maxLength={60} /></FormRow>
            <FormRow label="Driver Mobile"><input className="field-input" style={{ width: 170 }} inputMode="numeric" value={f.driver_phone} onChange={(e) => setF({ ...f, driver_phone: mobile10(e.target.value) })} maxLength={10} /></FormRow>
            <FormRow label={trip.direction === 'dispatch' ? 'Going to (party / route) :' : 'Received From (supplier) :'}><input className="field-input" style={{ width: 320 }} value={f.party} onChange={(e) => setF({ ...f, party: e.target.value })} maxLength={100} /></FormRow>
            <FormRow label="Purpose / Remarks"><input className="field-input" style={{ width: 320 }} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} maxLength={200} /></FormRow>
          </>
        )}
        {section === 'weights' && (
          <>
            {trip.tare_kg != null && <><FormRow label="Tare Weight(Kgs)" required><input className="field-input" style={{ width: 170, fontWeight: 700 }} inputMode="decimal" value={tare.kg} onChange={(e) => setTare({ ...tare, kg: e.target.value })} required /></FormRow>
              <WhenRows label="Tare" value={tare} onChange={(w) => setTare({ ...tare, ...w })} /></>}
            {trip.gross_kg != null && <><FormRow label="Gross Weight(Kgs)" required><input className="field-input" style={{ width: 170, fontWeight: 700 }} inputMode="decimal" value={gross.kg} onChange={(e) => setGross({ ...gross, kg: e.target.value })} required /></FormRow>
              <WhenRows label="Gross" value={gross} onChange={(w) => setGross({ ...gross, ...w })} /></>}
            {trip.tare_kg != null && trip.gross_kg != null && <FormRow label="Reason (optional)"><input className="field-input" style={{ width: 320 }} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} /></FormRow>}
          </>
        )}
        {section === 'out' && <WhenRows label="Out" value={out} onChange={setOut} />}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save changes'}</button>
      </div>
    </TripModal>
  );
}

interface Change { field: string; from: string; to: string }
interface Event { id: number; action: string; user: string; at: string; changes: Change[] }
const ACTION: Record<string, string> = {
  entry: 'Vehicle entry', tare: 'Tare weight', gross: 'Gross weight', production: 'Loaded / received', gate_pass: 'Gate pass', out: 'Vehicle out', cancel: 'Cancelled', crates_returned: 'Crates returned',
  edit_entry: 'Entry changed', edit_weight: 'Weighment changed', edit_loading: 'Loading changed', edit_out: 'Out time changed',
};
const FIELD: Record<string, string> = {
  entry_date: 'Date', vehicle_no: 'Vehicle No', driver: 'Driver', driver_phone: 'Driver mobile', party: 'Party', purpose: 'Purpose', tare_kg: 'Tare KG', tare_at: 'Tare time', gross_kg: 'Gross KG', gross_at: 'Gross time',
  net_kg: 'Net KG', crates_returned: 'Crates returned', reason: 'Reason', load: 'Products', crates: 'Crates', out_at: 'Out time',
};

/** Who did each step of a trip and every change made after, with the old and the new value. */
export function VehicleHistoryDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const [rows, setRows] = useState<Event[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get<Event[]>(`/vehicle-trips/${trip.id}/history`).then((r) => setRows(r.data)).catch((err) => setError(getApiErrorMessage(err, 'Could not load the history.'))); }, [trip.id]);
  return (
    <TripModal title={`History ${trip.trip_no} - ${trip.vehicle_no}`} onClose={onClose}>
      {error && <ErrorBanner message={error} />}
      <div className="card" style={{ padding: 16, overflowX: 'auto' }}>
        <table className="data-grid">
          <thead><tr><th className="l">When</th><th className="l">By</th><th className="l">What</th><th className="l">Old value → New value</th></tr></thead>
          <tbody>
            {(rows ?? []).map((r) => (
              <tr key={r.id}>
                <td className="l">{formatDateTimeDDMMYYYY(r.at)}</td>
                <td className="l">{r.user}</td>
                <td className="l">{ACTION[r.action] ?? r.action}</td>
                <td className="l" style={{ whiteSpace: 'normal' }}>{r.changes.map((c) => <div key={c.field}><strong>{FIELD[c.field] ?? c.field}:</strong> <s>{c.from}</s> → {c.to}</div>)}</td>
              </tr>
            ))}
            {rows?.length === 0 && <tr><td className="l" colSpan={4}>Nothing recorded.</td></tr>}
          </tbody>
        </table>
      </div>
    </TripModal>
  );
}
