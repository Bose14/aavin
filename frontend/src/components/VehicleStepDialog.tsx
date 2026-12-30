import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import api, { getApiErrorMessage } from '../lib/api';
import { clock12Now, clock24, getLocalTodayIso, mobile10 } from '../lib/format';
import { ErrorBanner } from './UiPrimitives';
import { Field, FormRow } from './FormKit';
import { GetWeight } from './GetWeight';
import { serialApi } from '../lib/serialPort';

export interface TripItem { product_id: number; product: string; qty: number; uom: string; trays: number | null }
export interface Trip {
  tare_at: string | null; gross_at: string | null; out_at: string | null; edited_at: string | null; edited_by: string | null;
  crates_returned: number | null; crates_returned_at: string | null; crates_returned_by: string | null; crate_account: { crates_sent: number; crates_missing: number; crate_penalty: number; crate_rate: number } | null;
  id: number; trip_no: string; direction: 'dispatch' | 'purchase'; entry_date: string; vehicle_no: string; driver: string | null; driver_phone: string | null; party: string | null; purpose: string | null;
  stage: 'at_gate' | 'first_weighed' | 'production_done' | 'second_weighed' | 'out' | 'cancelled'; tare_kg: number | null; gross_kg: number | null; net_kg: number | null; expected_kg: number | null; diff_kg: number | null;
  reason: string | null; crates: number | null; loaded_kg: number | null; tolerance_kg: number; trays_total: number; ticket_no: string | null; weighment_slip_no?: number | null; gate_pass_no: string | null; gate_pass_at: string | null; gate_pass_by: string | null; first_weight: 'tare' | 'gross'; next: { step: string; team: 'gate' | 'production' } | null; items: TripItem[];
}
/** A product a vehicle can carry: by tray count (pouches, milk) or by quantity. */
interface Prod { id: number; name: string; unit: string; mode: 'tray' | 'qty'; per_tray: number | null; per_tray_unit: 'pouches' | 'L' | null; tray_kg: number | null }

export type StepMode = { kind: 'entry' } | { kind: 'weight'; trip: Trip } | { kind: 'production'; trip: Trip; edit?: boolean } | { kind: 'crates'; trip: Trip };

/** The dialog frame of the vehicle screens; with `onSubmit` its body is a form. */
export function TripModal({ title, onClose, onSubmit, children }: { title: string; onClose: () => void; onSubmit?: (e: React.FormEvent) => void; children: React.ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', zIndex: 9999, padding: '1rem', overflowY: 'auto' }} onClick={onClose}>
      <form onSubmit={onSubmit ?? ((e) => e.preventDefault())} style={{ width: '100%', maxWidth: 720, margin: 'auto', background: '#f8fafc', borderRadius: 10, padding: '1.25rem' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>{title}</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </form>
    </div>
  );
}

/** One small dialog for the typed steps of a vehicle trip: gate entry, a weighbridge reading, loading / receiving and the crates returned. */
export default function VehicleStepDialog({ mode, onClose, onDone }: { mode: StepMode; onClose: () => void; onDone: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [routes, setRoutes] = useState<string[]>([]);
  const [f, setF] = useState({ direction: 'dispatch', vehicle_no: '', driver: '', driver_phone: '', party: '', purpose: '', entry_date: getLocalTodayIso() });
  const [kg, setKg] = useState('');
  const [reason, setReason] = useState('');
  const [wDate, setWDate] = useState(getLocalTodayIso());
  const [wClock, setWClock] = useState(() => clock12Now());
  const [prods, setProds] = useState<Prod[]>([]);
  const { profile } = useAuth();
  const isProduction = String(profile?.role ?? '').toLowerCase() === 'production';
  const editing = mode.kind === 'production' && mode.edit === true;
  const [lines, setLines] = useState<Array<{ product_id: string; qty: string; trays: string }>>(() => (mode.kind === 'production' && mode.edit && mode.trip.items.length
    ? mode.trip.items.map((i) => ({ product_id: String(i.product_id), qty: i.trays == null ? String(i.qty) : '', trays: i.trays == null ? '' : String(i.trays) }))
    : [{ product_id: '', qty: '', trays: '' }]));
  const [date, setDate] = useState(getLocalTodayIso());
  // crates sent follows the trays until it is typed (curd sachets loaded by quantity have crates but no trays)
  const [cratesSent, setCratesSent] = useState<string | null>(() => (mode.kind === 'production' && mode.edit && mode.trip.crates != null ? String(mode.trip.crates) : null));
  const [returned, setReturned] = useState(() => (mode.kind === 'crates' ? String(mode.trip.crates_returned ?? mode.trip.crate_account?.crates_sent ?? '') : ''));
  useEffect(() => {
    if (mode.kind !== 'entry') return;
    api.get<string[]>('/vehicle-trips/routes', { params: { direction: f.direction } }).then((r) => setRoutes(r.data)).catch(() => setRoutes([]));
  }, [mode.kind, f.direction]);
  useEffect(() => {
    if (mode.kind !== 'production') return;
    api.get<Prod[]>('/vehicle-trips/products', { params: { direction: mode.trip.direction } }).then((r) => setProds(r.data)).catch((err) => setError(getApiErrorMessage(err, 'Could not load the products.')));
  }, [mode.kind]);

  const trip = mode.kind === 'entry' ? null : mode.trip;
  const second = trip != null && trip.stage === 'production_done';
  const weightName = trip == null ? '' : second ? (trip.first_weight === 'tare' ? 'gross' : 'tare') : trip.first_weight;
  const title = mode.kind === 'entry' ? 'Marketing Vehicle Entry' : mode.kind === 'crates' ? `Crates returned - ${trip!.vehicle_no}` : mode.kind === 'weight' ? `${weightName === 'tare' ? 'Tare' : 'Gross'} weight - ${trip!.vehicle_no}` : `${editing ? 'Edit ' : ''}${trip!.direction === 'dispatch' ? 'Loading' : 'Receiving'} - ${trip!.vehicle_no}`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (mode.kind === 'entry') await api.post('/vehicle-trips', f);
      else if (mode.kind === 'weight') {
        const time = clock24(wClock.time, wClock.ampm);
        if (!time) { setError('Enter the time as HH:MM (12 hour) and choose AM or PM.'); setBusy(false); return; }
        if (!(Number(kg) > 0)) { setError(isProduction ? 'Enter the weight, or click Get weight.' : 'Click Get weight to read the weight from the weighbridge.'); setBusy(false); return; }
        await api.post(`/vehicle-trips/${mode.trip.id}/weight`, { kg: Number(kg), reason, date: wDate, time });
      }
      else if (mode.kind === 'crates') await api.post(`/vehicle-trips/${mode.trip.id}/crates`, { returned });
      else {
        const body = { date, crates: cratesSent ?? undefined, items: lines.filter((l) => l.product_id).map((l) => (prods.find((x) => String(x.id) === l.product_id)?.mode === 'tray' ? { product_id: Number(l.product_id), trays: Number(l.trays) } : { product_id: Number(l.product_id), qty: Number(l.qty) })) };
        if (editing) await api.put(`/vehicle-trips/${mode.trip.id}/loading`, body);
        else await api.post(`/vehicle-trips/${mode.trip.id}/production`, body);
      }
      onDone(); onClose();
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save.')); } finally { setBusy(false); }
  };
  const setLine = (n: number, patch: Partial<{ product_id: string; qty: string; trays: string }>) => setLines((l) => l.map((x, i) => (i === n ? { ...x, ...patch } : x)));

  return (
    <TripModal title={title} onClose={onClose} onSubmit={submit}>
        {error && <ErrorBanner message={error} />}
        {mode.kind === 'entry' && (
          <div className="card" style={{ padding: 16 }}>
            <FormRow label="Vehicle goes">
              <select className="field-input" value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value })}>
                <option value="dispatch">Out with our products (tare first)</option>
                <option value="purchase">In with bought products (gross first)</option>
              </select>
            </FormRow>
            <FormRow label="Date"><input type="date" className="field-input" style={{ width: 170 }} value={f.entry_date} onChange={(e) => setF({ ...f, entry_date: e.target.value })} required /></FormRow>
            <FormRow label="Vehicle No" required><input className="field-input" style={{ width: 170 }} value={f.vehicle_no} onChange={(e) => setF({ ...f, vehicle_no: e.target.value.toUpperCase() })} required maxLength={20} /></FormRow>
            <FormRow label="Driver"><input className="field-input" style={{ width: 260 }} value={f.driver} onChange={(e) => setF({ ...f, driver: e.target.value })} maxLength={60} /></FormRow>
            <FormRow label="Driver Mobile"><input className="field-input" style={{ width: 170 }} inputMode="numeric" value={f.driver_phone} onChange={(e) => setF({ ...f, driver_phone: mobile10(e.target.value) })} maxLength={10} /></FormRow>
            <FormRow label={f.direction === 'dispatch' ? 'Going to (party / route) :' : 'Received From (supplier) :'}><input className="field-input" style={{ width: 320 }} list="vehicle-routes" placeholder="Choose, or type a new one" value={f.party} onChange={(e) => setF({ ...f, party: e.target.value })} maxLength={100} />
              <datalist id="vehicle-routes">{routes.map((r) => <option key={r} value={r} />)}</datalist></FormRow>
            <FormRow label="Purpose / Remarks"><input className="field-input" style={{ width: 320 }} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} maxLength={200} /></FormRow>
          </div>
        )}
        {mode.kind === 'weight' && (() => {
          const t = trip!;
          const label = weightName === 'tare' ? 'Tare' : 'Gross';
          const firstKg = second ? (t.first_weight === 'tare' ? t.tare_kg : t.gross_kg) : null;
          const net = second && firstKg != null && Number(kg) > 0 ? Math.abs((weightName === 'gross' ? Number(kg) : firstKg) - (weightName === 'gross' ? firstKg : Number(kg))) : null;
          const loaded = t.items.filter((i) => i.uom === 'kg').reduce((a, i) => a + i.qty, 0);
          // goods going out: gross should be tare + the loaded products (trays and their milk), within the tolerance
          const check = second && t.direction === 'dispatch' && t.loaded_kg != null && t.tare_kg != null;
          const expectedGross = check ? t.tare_kg! + t.loaded_kg! : null;
          const diff = check && Number(kg) > 0 ? Number(kg) - expectedGross! : null;
          const off = diff != null && Math.abs(diff) > t.tolerance_kg;
          // Production can type the weight; other logins only where the browser cannot read the weighbridge (else Get weight fills it)
          const readOnlyWeight = !isProduction && serialApi() != null;
          return (
            <div className="card" style={{ padding: 16 }}>
              <FormRow label="Vehicle No"><input className="field-input" value={t.vehicle_no} readOnly style={{ width: 170 }} /></FormRow>
              <FormRow label="Driver"><input className="field-input" value={[t.driver, t.driver_phone].filter(Boolean).join(' · ')} readOnly style={{ width: 260 }} /></FormRow>
              <FormRow label={t.direction === 'dispatch' ? 'Going to :' : 'Received From :'}><input className="field-input" value={t.party ?? ''} readOnly style={{ width: 260 }} /></FormRow>
              <FormRow label="Trip ID"><input className="field-input" style={{ width: 170, fontWeight: 700 }} value={t.trip_no} readOnly /></FormRow>
              {second && firstKg != null && <FormRow label={`${t.first_weight === 'tare' ? 'Tare' : 'Gross'} Weight(Kgs)`}><input className="field-input" value={firstKg} readOnly style={{ width: 170 }} /></FormRow>}
              {check && <FormRow label="Loaded Trays"><input className="field-input" value={t.trays_total} readOnly style={{ width: 170 }} /></FormRow>}
              {check && <FormRow label="Product Weight(Kgs)"><input className="field-input" value={t.loaded_kg!.toFixed(1)} readOnly style={{ width: 170 }} title="Milk and trays of what was loaded" /></FormRow>}
              {check && <FormRow label="Tare + Product(Kgs)"><input className="field-input" value={expectedGross!.toFixed(1)} readOnly style={{ width: 170 }} /></FormRow>}
              {!check && second && loaded > 0 && <FormRow label={t.direction === 'dispatch' ? 'Loaded Weight(Kgs)' : 'Received Weight(Kgs)'}><input className="field-input" value={loaded} readOnly style={{ width: 170 }} /></FormRow>}
              <FormRow label={`${label} Weight Date`}><input type="date" className="field-input" style={{ width: 170 }} value={wDate} max={getLocalTodayIso()} onChange={(e) => setWDate(e.target.value)} required /></FormRow>
              <FormRow label={`${label} Time(HHMM)[12 hour format]`}>
                <input className="field-input" style={{ width: 90 }} value={wClock.time} onChange={(e) => setWClock({ ...wClock, time: e.target.value })} placeholder="02:35" maxLength={5} required />
                <select className="field-input" style={{ width: 80 }} value={wClock.ampm} onChange={(e) => setWClock({ ...wClock, ampm: e.target.value as 'AM' | 'PM' })}><option>AM</option><option>PM</option></select>
              </FormRow>
              <FormRow label={`${label} Weight(Kgs)`} required>
                <input className="field-input" style={{ width: 170, fontWeight: 700 }} inputMode="decimal" value={kg} readOnly={readOnlyWeight} placeholder={readOnlyWeight ? 'Click Get weight' : 'Type or Get weight'} onChange={(e) => setKg(e.target.value)} />
                <GetWeight onTake={(w) => setKg(String(w))} />
                {diff != null && (
                  <span style={{ fontWeight: 700, color: off ? '#b91c1c' : '#166534' }}>
                    Difference {diff > 0 ? '+' : ''}{diff.toFixed(1)} kg {off ? `(more than ${t.tolerance_kg} kg)` : '(OK)'}
                  </span>
                )}
              </FormRow>
              {second && <FormRow label="Net Weight(Kgs)"><input className="field-input" style={{ width: 170 }} value={net == null ? '' : net.toFixed(1)} readOnly /></FormRow>}
              {second && (off || (!check && t.direction === 'purchase')) && <FormRow label={off ? `Reason (optional, gross is more than ${t.tolerance_kg} kg off)` : 'Reason (only if net differs from received)'}><input className="field-input" style={{ width: 320 }} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} /></FormRow>}
            </div>
          );
        })()}
        {mode.kind === 'crates' && (
          <div className="card" style={{ padding: 16 }}>
            <FormRow label="Trip ID"><input className="field-input" style={{ width: 170 }} value={trip!.trip_no} readOnly /></FormRow>
            <FormRow label="Going to :"><input className="field-input" style={{ width: 260 }} value={trip!.party ?? ''} readOnly /></FormRow>
            <FormRow label="Crates sent"><input className="field-input" style={{ width: 170 }} value={trip!.crate_account?.crates_sent ?? ''} readOnly /></FormRow>
            <FormRow label="Crates returned" required><input className="field-input" style={{ width: 170, fontWeight: 700 }} inputMode="numeric" value={returned} onChange={(e) => setReturned(e.target.value.replace(/\D/g, ''))} required autoFocus /></FormRow>
          </div>
        )}
        {mode.kind === 'production' && (() => {
          const dispatch = trip!.direction === 'dispatch';
          const rowInfo = (l: { product_id: string; qty: string; trays: string }) => {
            const p = prods.find((x) => String(x.id) === l.product_id);
            if (!p || p.mode !== 'tray') return null;
            const trays = Number(l.trays) || 0;
            return `${trays * (p.per_tray ?? 0)} ${p.per_tray_unit === 'L' ? 'L' : 'pouches'} · ${(trays * (p.tray_kg ?? 0)).toFixed(1)} kg`;
          };
          const totalTrays = lines.reduce((a, l) => a + (prods.find((x) => String(x.id) === l.product_id)?.mode === 'tray' ? Number(l.trays) || 0 : 0), 0);
          const totalKg = lines.reduce((a, l) => { const p = prods.find((x) => String(x.id) === l.product_id); return a + (p?.mode === 'tray' ? (Number(l.trays) || 0) * (p.tray_kg ?? 0) : 0); }, 0);
          return (
            <div className="card" style={{ padding: 16 }}>
              <FormRow label="Vehicle No"><input className="field-input" value={trip!.vehicle_no} readOnly style={{ width: 170 }} /></FormRow>
              {!editing && <Field label="Date" size="sm"><input type="date" className="field-input" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>}
              <table className="data-grid" style={{ marginTop: 10 }}>
                <thead><tr><th className="l">Product</th><th>{dispatch ? 'Trays / Quantity' : 'Quantity'}</th><th className="l">Loads</th><th /></tr></thead>
                <tbody>
                  {lines.map((l, n) => {
                    const p = prods.find((x) => String(x.id) === l.product_id);
                    return (
                      <tr key={n}>
                        <td className="l"><select className="cell-input l" style={{ width: 240 }} value={l.product_id} onChange={(e) => setLine(n, { product_id: e.target.value, qty: '', trays: '' })}><option value="">Choose</option>{prods.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></td>
                        <td>
                          {p?.mode === 'tray'
                            ? <><input className="cell-input" style={{ width: 90, textAlign: 'right' }} inputMode="numeric" value={l.trays} onChange={(e) => setLine(n, { trays: e.target.value.replace(/\D/g, '') })} required /> trays</>
                            : <><input className="cell-input" style={{ width: 100, textAlign: 'right' }} inputMode="decimal" value={l.qty} onChange={(e) => setLine(n, { qty: e.target.value })} required={!!l.product_id} /> {p ? (p.unit === 'Nos' ? 'Nos' : 'KG') : ''}</>}
                        </td>
                        <td className="l">{rowInfo(l) ?? ''}</td>
                        <td>{lines.length > 1 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLines((x) => x.filter((_, i) => i !== n))}>✕</button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => setLines((x) => [...x, { product_id: '', qty: '', trays: '' }])}>+ Add product</button>
              {dispatch && totalTrays > 0 && <div style={{ marginTop: 10, fontWeight: 700 }}>Total {totalTrays} trays · product weight {totalKg.toFixed(1)} kg (each tray with its milk is {(prods.find((x) => x.tray_kg != null)?.tray_kg ?? 0).toFixed(3)} kg)</div>}
              {dispatch && <Field label="Crates sent (to be returned)" size="sm"><input className="field-input" inputMode="numeric" value={cratesSent ?? (totalTrays || '')} onChange={(e) => setCratesSent(e.target.value.replace(/\D/g, ''))} /></Field>}
              <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: 8 }}>{dispatch ? 'Saving takes these out of stock: pouches by the pouches in a tray (pack template), milk by the litres in a tray (Unit Setup). The Loads column shows the result.' : 'Saving adds these to stock.'} Milk in litres for another dairy goes through Transfer to Other Dairy.</div>
            </div>
          );
        })()}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
        </div>
    </TripModal>
  );
}
