import { supabase } from '../supabase';
import { MfgError } from './mfgStore';
import { listTrips } from './vehicleTripStore';
import { fetchTrip, istTimestamp } from './tripStore';
import { at } from './json';
import type { Row } from './json';
import { weighmentSlip, type Slip, type Weight } from './weighmentSlip';

const str = (...v: unknown[]) => { const x = v.find((y) => y != null && String(y).trim() !== ''); return x == null ? null : String(x); };
const num = (v: unknown) => (v == null || v === '' ? null : Number(v));
const weight = (kg: unknown, when: unknown, by: unknown): Weight | null => (Number(kg) > 0 ? { kg: Number(kg), at: str(when), by: str(by) } : null);

async function takeNumber(kind: 'tanker' | 'vehicle', id: number, unit: string): Promise<number> {
  const { data, error } = await supabase.rpc('take_weighment_slip_no', { p_kind: kind, p_id: id, p_unit: Number(unit) });
  if (error) throw new Error(error.message);
  if (data == null) throw new MfgError('Record not found', 404);
  return Number(data);
}

async function unitName(unit: string) {
  const { data, error } = await supabase.from('dairy_units').select('name').eq('id', unit).maybeSingle();
  if (error) throw new Error(error.message);
  return String(data?.name ?? '');
}

const NO_WEIGHT = 'No weight is recorded for this vehicle yet.';

async function tankerSlip(unit: string, id: number): Promise<Slip> {
  const found = await fetchTrip(unit, String(id));
  if (!found) throw new MfgError('Tanker record not found', 404);
  const t = found.row as Row;
  const stage = (k: string) => (at(t.stage_data, k) ?? {}) as Row;
  const g = stage('gross_weight'); const e = stage('tare_weight'); const entry = stage('vehicle_entered');
  // The date and time typed on the weighment form; the time of saving when none was typed.
  const when = (date: unknown, time: unknown, saved: unknown) => (str(date) && str(time) ? istTimestamp(String(date), String(time)) : str(saved));
  const gross = weight(t.gross_weight_kg, when(g.gross_date, g.entry_time, g.done_at), g.done_by_name);
  const tare = weight(t.tare_weight_kg, when(e.tare_date, e.tare_time, e.done_at), e.done_by_name);
  if (!gross && !tare) throw new MfgError(NO_WEIGHT);
  return weighmentSlip({
    slip_no: await takeNumber('tanker', id, unit), unit_name: await unitName(unit), type: 'MILK', material: 'MILK',
    supplier: str(t.route_name), invoice_no: str(t.dc_number), invoice_date: str(t.date), arrival_at: str(entry.entry_date, entry.done_at),
    vehicle_no: String(t.tanker_number ?? ''), driver: str(t.driver_name), seal_no: str(t.seal_number),
    fat_pct: num(t.dispatch_fat_pct), snf_pct: num(t.dispatch_snf_pct), litres: num(t.quantity_dispatched) || null,
    tare, gross, first: 'gross',
  });
}

async function vehicleSlip(unit: string, id: number): Promise<Slip> {
  const { data, error } = await supabase.from('mfg_vehicle_trips').select('entry_date').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new MfgError('Vehicle trip not found', 404);
  const t = (await listTrips(unit, { from: String(data.entry_date), to: String(data.entry_date) })).find((x) => x.id === id);
  if (!t) throw new MfgError('Vehicle trip not found', 404);
  const gross = weight(t.gross_kg, t.gross_at, t.signed_by);
  const tare = weight(t.tare_kg, t.tare_at, t.signed_by);
  if (!gross && !tare) throw new MfgError(NO_WEIGHT);
  return weighmentSlip({
    slip_no: await takeNumber('vehicle', id, unit), unit_name: await unitName(unit), type: t.direction === 'purchase' ? 'PURCHASE' : 'DESPATCH',
    material: t.items.map((i) => i.product).join(', ') || str(t.purpose), supplier: t.party, invoice_no: null, invoice_date: t.entry_date, arrival_at: t.entered_at,
    vehicle_no: t.vehicle_no, driver: t.driver, seal_no: null, fat_pct: null, snf_pct: null, litres: null,
    tare, gross, first: t.first_weight === 'gross' ? 'gross' : 'tare',
  });
}

export const getWeighmentSlip = (unit: string, kind: string, id: number): Promise<Slip> => {
  if (kind === 'tanker') return tankerSlip(unit, id);
  if (kind === 'vehicle') return vehicleSlip(unit, id);
  throw new MfgError('Unknown slip', 404);
};
