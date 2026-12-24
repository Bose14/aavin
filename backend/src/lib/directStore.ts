/**
 * BMC milk sent straight to another union. Stored as a tanker trip with its BMC loadings (so the BMC balances and
 * the Milk ACK statement see it) marked direct_dispatch: it never passes our gate, QC or unloading.
 */
import { supabase } from '../supabase';
import { saveDispatchEdit, readDispatchForm, type DispatchEditBody } from './dispatchEditStore';
import { planDirectReceipt, type DirectLoading, type DirectReceipt } from './directReceipt';
import { findTanker, istTimestamp, shiftFromTime, CorrectionError } from './tripStore';
import type { LegacyTripRow } from './tripStore';
import { milkMode, milkModeLabel, one, r2 } from './common';

interface TripRow {
  id: number | string; trip_date: string; capacity_litres: number | string; driver_name: string | null; milk_mode: string | null;
  qc_status: string | null; received_litres: number | string | null; received_fat_pct: number | string | null; received_snf_pct: number | string | null;
  direct_receipt: DirectReceipt | null;
  tankers: { vehicle_number: string } | Array<{ vehicle_number: string }> | null;
  dairy_destinations: { code: string; name: string } | Array<{ code: string; name: string }> | null;
  trip_loadings: Array<DirectLoading & { fat_pct: number | string | null; snf_pct: number | string | null; bmcs: { name: string } | Array<{ name: string }> | null }>;
}
const SELECT = 'id, trip_date, capacity_litres, driver_name, milk_mode, qc_status, received_litres, received_fat_pct, received_snf_pct, direct_receipt, '
  + 'tankers(vehicle_number), dairy_destinations(code, name), trip_loadings(bmc_id, dc_number, cell_key, quantity_litres, fat_pct, snf_pct, bmcs(name))';
const num = (v: unknown) => (v == null ? null : Number(v));

function shape(t: TripRow) {
  const lines = t.trip_loadings.map((l) => ({
    bmc_id: String(l.bmc_id), bmc_name: String(one(l.bmcs)?.name ?? ''), dc_number: l.dc_number, cell_key: l.cell_key,
    quantity_litres: Number(l.quantity_litres), fat_pct: num(l.fat_pct), snf_pct: num(l.snf_pct),
  }));
  const qty = r2(lines.reduce((s, l) => s + l.quantity_litres, 0));
  const avg = (k: 'fat_pct' | 'snf_pct') => (qty > 0 ? r2(lines.reduce((s, l) => s + l.quantity_litres * (l[k] ?? 0), 0) / qty) : null);
  return {
    id: Number(t.id), trip_date: t.trip_date, vehicle_number: one(t.tankers)?.vehicle_number ?? '', driver_name: t.driver_name,
    destination: one(t.dairy_destinations)?.name ?? '', mode_of_milk: milkModeLabel(t.milk_mode),
    dc_numbers: [...new Set(lines.map((l) => l.dc_number))].join(', '), bmcs: [...new Set(lines.map((l) => l.bmc_name))].join(', '),
    sent_qty: qty, sent_fat_pct: avg('fat_pct'), sent_snf_pct: avg('snf_pct'),
    status: t.qc_status === 'accepted' ? 'received' : t.qc_status === 'rejected' ? 'rejected' : 'in_transit',
    received_qty: num(t.received_litres), received_fat_pct: num(t.received_fat_pct), received_snf_pct: num(t.received_snf_pct),
    receipt: t.direct_receipt, lines,
  };
}

export async function listDirect(dairyUnitId: string, from?: string, to?: string) {
  let q = supabase.from('tanker_trips').select(SELECT).eq('dairy_unit_id', dairyUnitId).eq('direct_dispatch', true).neq('status', 'cancelled');
  if (from) q = q.gte('trip_date', from);
  if (to) q = q.lte('trip_date', to);
  const { data, error } = await q.order('trip_date', { ascending: false }).order('id', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as TripRow[]).map(shape);
}

async function getDirect(dairyUnitId: string, id: number) {
  const { data, error } = await supabase.from('tanker_trips').select(SELECT).eq('dairy_unit_id', dairyUnitId).eq('direct_dispatch', true).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? shape(data as unknown as TripRow) : null;
}

/** The trip as the dispatch form reads and writes it. */
const formRow = (id: number | string, tanker: string) => ({ id, tanker_number: tanker }) as unknown as LegacyTripRow;

export async function readDirectForm(dairyUnitId: string, id: number) {
  const t = await getDirect(dairyUnitId, id);
  return t ? readDispatchForm(dairyUnitId, formRow(t.id, t.vehicle_number), []) : null;
}

/** The same checks as the admin's edit of a despatch note, with a destination required. */
async function writeNote(dairyUnitId: string, id: number | string, tanker: string, body: DispatchEditBody, userId: string | null) {
  await saveDispatchEdit({ dairyUnitId, row: formRow(id, tanker), stages: [], body, userId });
  const time = String(body.dispatch_time ?? '');
  const { error } = await supabase.from('trip_loadings')
    .update({ shift: shiftFromTime(time), dispatch_at: istTimestamp(String(body.dispatch_date), time) }).eq('trip_id', id);
  if (error) throw new Error(error.message);
  const { error: tErr } = await supabase.from('tanker_trips')
    .update({ exited_at: istTimestamp(String(body.dispatch_date), time) }).eq('id', id).eq('dairy_unit_id', dairyUnitId);
  if (tErr) throw new Error(tErr.message);
}

function checkDestination(body: DispatchEditBody) {
  if (!String(body.destination_id ?? '').trim()) throw new CorrectionError('Select the union this milk goes to.');
}

export async function createDirect(dairyUnitId: string, body: DispatchEditBody, userId: string | null) {
  checkDestination(body);
  if (!milkMode(body.milk_mode)) throw new CorrectionError('Select the mode of milk.');
  const tanker = await findTanker(dairyUnitId, String(body.tanker_number ?? ''));
  if (!tanker) throw new CorrectionError('Choose a registered tanker.');
  // exited_at set from the start: the tanker is not "at the plant" or busy
  const { data, error } = await supabase.from('tanker_trips').insert({
    tanker_id: tanker.id, dairy_unit_id: dairyUnitId, trip_date: String(body.dispatch_date ?? '').slice(0, 10) || new Date().toISOString().slice(0, 10),
    status: 'exited', exited_at: new Date().toISOString(), cells: tanker.cells,
    capacity_litres: tanker.cells.reduce((s, c) => s + Number(c.capacity_litres || 0), 0), direct_dispatch: true, created_by: userId,
  }).select('id').single();
  if (error) throw new Error(error.message);
  try {
    await writeNote(dairyUnitId, data.id, tanker.vehicle_number, body, userId);
  } catch (err) {
    await supabase.from('tanker_trips').delete().eq('id', data.id).eq('dairy_unit_id', dairyUnitId);
    throw err;
  }
  return getDirect(dairyUnitId, Number(data.id));
}

export async function updateDirect(dairyUnitId: string, id: number, body: DispatchEditBody, userId: string | null) {
  const t = await getDirect(dairyUnitId, id);
  if (!t) return null;
  if (t.status !== 'in_transit') throw new CorrectionError('This dispatch is acknowledged. Delete its acknowledgement first, then edit it.');
  checkDestination(body);
  await writeNote(dairyUnitId, id, t.vehicle_number, body, userId);
  return getDirect(dairyUnitId, id);
}

export async function deleteDirect(dairyUnitId: string, id: number): Promise<boolean> {
  const { error, count } = await supabase.from('tanker_trips').delete({ count: 'exact' }).eq('id', id).eq('dairy_unit_id', dairyUnitId).eq('direct_dispatch', true);
  if (error) throw new Error(error.message);
  return !!count;
}

export async function saveDirectReceipt(dairyUnitId: string, id: number, body: Record<string, unknown>) {
  const t = await getDirect(dairyUnitId, id);
  if (!t) return null;
  const plan = planDirectReceipt(t.lines, body);
  if (plan.error || !plan.receipt || !plan.acks) throw new CorrectionError(plan.error ?? 'Invalid acknowledgement');
  const { error: aErr } = await supabase.from('trip_acknowledgements')
    .upsert(plan.acks.map((a) => ({ trip_id: id, ...a })), { onConflict: 'trip_id,bmc_id,dc_number' });
  if (aErr) throw new Error(aErr.message);
  const { error } = await supabase.from('tanker_trips').update({
    qc_status: plan.receipt.status === 'rejected' ? 'rejected' : 'accepted',
    received_litres: plan.litres, received_fat_pct: plan.fat, received_snf_pct: plan.snf,
    direct_receipt: { ...plan.receipt, received_at: plan.receipt.received_at ?? new Date().toISOString() },
  }).eq('id', id).eq('dairy_unit_id', dairyUnitId).eq('direct_dispatch', true);
  if (error) throw new Error(error.message);
  return getDirect(dairyUnitId, id);
}

export async function clearDirectReceipt(dairyUnitId: string, id: number) {
  if (!(await getDirect(dairyUnitId, id))) return null;
  const { error: aErr } = await supabase.from('trip_acknowledgements').delete().eq('trip_id', id);
  if (aErr) throw new Error(aErr.message);
  const { error } = await supabase.from('tanker_trips')
    .update({ qc_status: null, received_litres: null, received_fat_pct: null, received_snf_pct: null, direct_receipt: null })
    .eq('id', id).eq('dairy_unit_id', dairyUnitId).eq('direct_dispatch', true);
  if (error) throw new Error(error.message);
  return getDirect(dairyUnitId, id);
}
