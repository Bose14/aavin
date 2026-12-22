import { useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { getLocalTodayIso, mobile10 } from '../lib/format';
import { ErrorBanner } from './UiPrimitives';
import { Field } from './FormKit';
import { ScaleTake } from './ScaleTake';

export interface TripItem { product_id: number; product: string; qty: number; uom: string }
export interface Trip {
  id: number; trip_no: string; direction: 'dispatch' | 'purchase'; entry_date: string; vehicle_no: string; driver: string | null; driver_phone: string | null; party: string | null; purpose: string | null;
  stage: 'at_gate' | 'first_weighed' | 'production_done' | 'second_weighed' | 'out' | 'cancelled'; tare_kg: number | null; gross_kg: number | null; net_kg: number | null; expected_kg: number | null; diff_kg: number | null;
  reason: string | null; crates: number | null; ticket_no: string | null; first_weight: 'tare' | 'gross'; next: { step: string; team: 'gate' | 'production' } | null; items: TripItem[];
}
interface Prod { id: number; name: string; unit: string }

export type StepMode = { kind: 'entry' } | { kind: 'weight'; trip: Trip } | { kind: 'production'; trip: Trip };

/** One small dialog for the three typed steps of a vehicle trip: gate entry, a weighbridge reading, and production loading / receiving. */
export default function VehicleStepDialog({ mode, onClose, onDone }: { mode: StepMode; onClose: () => void; onDone: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ direction: 'dispatch', vehicle_no: '', driver: '', driver_phone: '', party: '', purpose: '', entry_date: getLocalTodayIso() });
  const [kg, setKg] = useState('');
  const [reason, setReason] = useState('');
  const [ticket, setTicket] = useState('');
  const [crates, setCrates] = useState('');
  const [prods, setProds] = useState<Prod[]>([]);
  const [lines, setLines] = useState<Array<{ product_id: string; qty: string }>>([{ product_id: '', qty: '' }]);
  const [date, setDate] = useState(getLocalTodayIso());
  useEffect(() => {
    if (mode.kind !== 'production') return;
    api.get<Prod[]>('/vehicle-trips/products').then((r) => setProds(r.data)).catch((err) => setError(getApiErrorMessage(err, 'Could not load the products.')));
  }, [mode.kind]);

  const trip = mode.kind === 'entry' ? null : mode.trip;
  const second = trip != null && trip.stage === 'production_done';
  const weightName = trip == null ? '' : second ? (trip.first_weight === 'tare' ? 'gross' : 'tare') : trip.first_weight;
  const title = mode.kind === 'entry' ? 'Vehicle entry' : mode.kind === 'weight' ? `${weightName === 'tare' ? 'Tare' : 'Gross'} weight - ${trip!.vehicle_no}` : `${trip!.direction === 'dispatch' ? 'Loading' : 'Receiving'} - ${trip!.vehicle_no}`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (mode.kind === 'entry') await api.post('/vehicle-trips', f);
      else if (mode.kind === 'weight') await api.post(`/vehicle-trips/${mode.trip.id}/weight`, { kg: Number(kg), reason, ticket_no: ticket });
      else await api.post(`/vehicle-trips/${mode.trip.id}/production`, { date, crates: crates === '' ? null : Number(crates), items: lines.filter((l) => l.product_id).map((l) => ({ product_id: Number(l.product_id), qty: Number(l.qty) })) });
      onDone(); onClose();
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save.')); } finally { setBusy(false); }
  };
  const setLine = (n: number, patch: Partial<{ product_id: string; qty: string }>) => setLines((l) => l.map((x, i) => (i === n ? { ...x, ...patch } : x)));

  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 9999, padding: '1rem', overflowY: 'auto' }} onClick={onClose}>
      <form onSubmit={submit} style={{ width: '100%', maxWidth: 640, margin: 'auto', background: '#f8fafc', borderRadius: 10, padding: '1.25rem' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>{title}</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {error && <ErrorBanner message={error} />}
        {mode.kind === 'entry' && (
          <div className="card" style={{ padding: 16, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <Field label="Vehicle goes">
              <select className="field-input" value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value })}>
                <option value="dispatch">Out with our products (tare first)</option>
                <option value="purchase">In with bought products (gross first)</option>
              </select>
            </Field>
            <Field label="Date" size="sm"><input type="date" className="field-input" value={f.entry_date} onChange={(e) => setF({ ...f, entry_date: e.target.value })} required /></Field>
            <Field label="Vehicle no"><input className="field-input" value={f.vehicle_no} onChange={(e) => setF({ ...f, vehicle_no: e.target.value })} required maxLength={20} /></Field>
            <Field label="Driver"><input className="field-input" value={f.driver} onChange={(e) => setF({ ...f, driver: e.target.value })} maxLength={60} /></Field>
            <Field label="Driver mobile" size="sm"><input className="field-input" inputMode="numeric" value={f.driver_phone} onChange={(e) => setF({ ...f, driver_phone: mobile10(e.target.value) })} maxLength={10} /></Field>
            <Field label={f.direction === 'dispatch' ? 'Going to (party / route)' : 'Coming from (supplier)'} size="grow"><input className="field-input" value={f.party} onChange={(e) => setF({ ...f, party: e.target.value })} maxLength={100} /></Field>
            <Field label="Purpose / remarks" size="grow"><input className="field-input" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} maxLength={200} /></Field>
          </div>
        )}
        {mode.kind === 'weight' && (
          <div className="card" style={{ padding: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <ScaleTake onTake={(w) => setKg(String(w))} />
            <Field label={`${weightName === 'tare' ? 'Tare' : 'Gross'} weight (KG)`}><input className="field-input" inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} required autoFocus /></Field>
            <Field label="Ticket no (weighbridge slip)" size="sm"><input className="field-input" value={ticket} onChange={(e) => setTicket(e.target.value)} maxLength={20} /></Field>
            {second && <Field label="Reason (only if the net differs from the loaded weight)" size="grow"><input className="field-input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} /></Field>}
            {second && trip!.items.length > 0 && <div style={{ fontSize: '0.82rem', color: '#64748b' }}>{trip!.direction === 'dispatch' ? 'Loaded' : 'Received'}: {trip!.items.map((i) => `${i.product} ${i.qty} ${i.uom === 'nos' ? 'Nos' : 'KG'}`).join(', ')}</div>}
          </div>
        )}
        {mode.kind === 'production' && (
          <div className="card" style={{ padding: 16 }}>
            <Field label="Date" size="sm"><input type="date" className="field-input" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
            {trip!.direction === 'dispatch' && <Field label="No. of crates (marketing vehicle)" size="sm"><input className="field-input" inputMode="numeric" value={crates} onChange={(e) => setCrates(e.target.value.replace(/\D/g, ''))} /></Field>}
            <table className="data-grid" style={{ marginTop: 10 }}>
              <thead><tr><th className="l">Product</th><th>Quantity</th><th /></tr></thead>
              <tbody>
                {lines.map((l, n) => {
                  const p = prods.find((x) => String(x.id) === l.product_id);
                  return (
                    <tr key={n}>
                      <td className="l"><select className="cell-input l" style={{ width: 240 }} value={l.product_id} onChange={(e) => setLine(n, { product_id: e.target.value })}><option value="">Choose</option>{prods.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></td>
                      <td><input className="cell-input" style={{ width: 100, textAlign: 'right' }} inputMode="decimal" value={l.qty} onChange={(e) => setLine(n, { qty: e.target.value })} required={!!l.product_id} /> {p ? (p.unit === 'Nos' ? 'Nos' : 'KG') : ''}</td>
                      <td>{lines.length > 1 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLines((x) => x.filter((_, i) => i !== n))}>✕</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => setLines((x) => [...x, { product_id: '', qty: '' }])}>+ Add product</button>
            <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: 8 }}>{trip!.direction === 'dispatch' ? 'Saving takes these out of stock. A marketing vehicle can be saved with crates only.' : 'Saving adds these to stock.'} Milk in litres goes through Transfer to Other Dairy.</div>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}
