import { supabase } from '../supabase';
import { MfgError, assertDayOpen, audit, getSettings } from './mfgStore';
import { stockBalances } from './mfgBatchStore';
import { stockEntry } from './mfgBatch';
import { weighmentTolerance } from './mfgPackStore';
import { vehiclePackRows } from './mfgPack';
import { DATE_RE, num, r3, todayIst } from './common';
import { getNextGatePassNo } from './gatePassStore';
import { getNorms, type Norms } from './unitNorms';
import { crateAccount, firstWeight, netWeight, nextStep, secondWeight, stageAfter, stageBefore, trayWeightKg, type Direction, type Stage, type Step } from './vehicleTrip';
import type { Row } from './json';

const DIRECTIONS: Direction[] = ['dispatch', 'purchase'];
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max) || null;

export interface TripItem { product_id: number; product: string; qty: number; uom: string; trays: number | null }
/** What the loaded products weigh (trays of milk and pouches, products by KG): null when something loaded has no known weight. */
export function loadedKg(items: TripItem[], trayKg: number): number | null {
  if (items.length === 0 || !items.every((i) => i.trays != null || i.uom === 'kg')) return null;
  return r3(trayWeightKg(items.reduce((a, i) => a + (i.trays ?? 0), 0), trayKg) + items.filter((i) => i.trays == null).reduce((a, i) => a + i.qty, 0));
}
const tripCtx = (t: Row) => ({ gatePassNo: (t.gate_pass_no as string) ?? null });
const shape = (t: Row, items: TripItem[], norms: Norms) => ({
  id: Number(t.id), trip_no: String(t.trip_no), direction: String(t.direction), entry_date: String(t.entry_date), vehicle_no: String(t.vehicle_no), driver: (t.driver as string) ?? null,
  driver_phone: (t.driver_phone as string) ?? null, party: (t.party as string) ?? null, purpose: (t.purpose as string) ?? null, stage: String(t.stage),
  entered_at: t.entered_at as string, tare_kg: t.tare_kg == null ? null : num(t.tare_kg), tare_at: (t.tare_at as string) ?? null, gross_kg: t.gross_kg == null ? null : num(t.gross_kg), gross_at: (t.gross_at as string) ?? null,
  crates: t.crates == null ? null : Number(t.crates), weighment_slip_no: t.weighment_slip_no == null ? null : Number(t.weighment_slip_no), ticket_no: (t.ticket_no as string) ?? null, signed_by: (t.signed_by as string) ?? null,
  loaded_kg: String(t.direction) === 'dispatch' ? loadedKg(items, norms.vehicle_tray_kg) : null, tolerance_kg: norms.vehicle_gross_tolerance_kg, trays_total: items.reduce((a, i) => a + (i.trays ?? 0), 0), net_kg: t.net_kg == null ? null : num(t.net_kg), expected_kg: t.expected_kg == null ? null : num(t.expected_kg), diff_kg: t.diff_kg == null ? null : num(t.diff_kg), reason: (t.reason as string) ?? null,
  production_at: (t.production_at as string) ?? null, out_at: (t.out_at as string) ?? null, remarks: (t.remarks as string) ?? null,
  first_weight: firstWeight(String(t.direction) as Direction), next: nextStep(String(t.stage) as Stage, tripCtx(t)), gate_pass_no: (t.gate_pass_no as string) ?? null, gate_pass_at: (t.gate_pass_at as string) ?? null, gate_pass_by: (t.gate_pass_by as string) ?? null, items,
  edited_at: (t.edited_at as string) ?? null, edited_by: (t.edited_by as string) ?? null,
  crates_returned: t.crates_returned == null ? null : Number(t.crates_returned), crates_returned_at: (t.crates_returned_at as string) ?? null, crates_returned_by: (t.crates_returned_by as string) ?? null,
  crate_account: crateAccount({ direction: String(t.direction), stage: String(t.stage), crates: t.crates == null ? null : Number(t.crates), returned: t.crates_returned == null ? null : Number(t.crates_returned), savedRate: t.crate_penalty_rs == null ? null : num(t.crate_penalty_rs) }, norms.vehicle_crate_penalty_rs),
});

export async function itemsOf(ids: number[]): Promise<Map<number, TripItem[]>> {
  const by = new Map<number, TripItem[]>();
  if (ids.length === 0) return by;
  const { data, error } = await supabase.from('mfg_vehicle_trip_items').select('trip_id, product_id, qty, uom, trays').in('trip_id', ids);
  if (error) throw new Error(error.message);
  const pids = [...new Set((data ?? []).map((i) => Number(i.product_id)))];
  const { data: ps } = pids.length ? await supabase.from('production_products').select('id, name').in('id', pids) : { data: [] as Row[] };
  const name = new Map((ps ?? []).map((p) => [Number(p.id), String(p.name)]));
  for (const i of data ?? []) { const k = Number(i.trip_id); by.set(k, [...(by.get(k) ?? []), { product_id: Number(i.product_id), product: name.get(Number(i.product_id)) ?? '', qty: num(i.qty), uom: String(i.uom), trays: i.trays == null ? null : Number(i.trays) }]); }
  return by;
}

export async function listTrips(unit: string, q: { from?: string; to?: string; open?: boolean }) {
  let query = supabase.from('mfg_vehicle_trips').select('*').eq('dairy_unit_id', unit).order('id', { ascending: false }).limit(300);
  if (q.from && DATE_RE.test(q.from)) query = query.gte('entry_date', q.from);
  if (q.to && DATE_RE.test(q.to)) query = query.lte('entry_date', q.to);
  if (q.open) query = query.not('stage', 'in', '(out,cancelled)');
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const items = await itemsOf((data ?? []).map((t) => Number(t.id)));
  const norms = await getNorms(unit);
  return (data ?? []).map((t) => shape(t, items.get(Number(t.id)) ?? [], norms));
}

export async function own(unit: string, id: number): Promise<Row> {
  const { data, error } = await supabase.from('mfg_vehicle_trips').select('*').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new MfgError('Vehicle trip not found', 404);
  return data;
}
const need = (t: Row, step: Step) => {
  if (String(t.stage) !== stageBefore(step)) {
    const n = nextStep(String(t.stage) as Stage, tripCtx(t));
    throw new MfgError(n ? `This vehicle is waiting for ${n.step.replace('_', ' ')} (${n.team} team).` : `This trip is ${t.stage}.`);
  }
};

/** Gate entry: a new vehicle arrives. */
export async function enterVehicle(unit: string, userId: string, userName: string, body: Record<string, unknown>) {
  const direction = String(body.direction ?? '') as Direction;
  if (!DIRECTIONS.includes(direction)) throw new MfgError('Choose whether the vehicle takes products out (dispatch) or brings them in (purchase).');
  const vehicle = String(body.vehicle_no ?? '').trim().toUpperCase().replace(/\s+/g, ' ').slice(0, 20);
  if (vehicle.length < 4) throw new MfgError('Enter the vehicle number.');
  const phone = String(body.driver_phone ?? '').trim();
  if (phone && !/^\d{10}$/.test(phone)) throw new MfgError('The driver mobile number must be 10 digits.');
  const date = DATE_RE.test(String(body.entry_date ?? '')) ? String(body.entry_date) : todayIst();
  const { data: open, error: oe } = await supabase.from('mfg_vehicle_trips').select('id').eq('dairy_unit_id', unit).eq('vehicle_no', vehicle).not('stage', 'in', '(out,cancelled)').limit(1);
  if (oe) throw new Error(oe.message);
  if ((open ?? []).length > 0) throw new MfgError(`Vehicle ${vehicle} is already inside. Take it out or cancel its trip first.`);
  const { data, error } = await supabase.from('mfg_vehicle_trips').insert({
    dairy_unit_id: unit, direction, entry_date: date, vehicle_no: vehicle, driver: text(body.driver, 60), driver_phone: phone || null, party: text(body.party, 100), purpose: text(body.purpose, 200), created_by: Number(userId),
  }).select('id').single();
  if (error) throw new Error(error.message);
  await audit(unit, 'vehicle_trip', data.id, 'entry', null, 'at_gate', userId, userName, { vehicle, direction });
  return { id: Number(data.id) };
}

/** The time on the weighbridge slip: `date` (YYYY-MM-DD) and `time` (HH:MM, 24 hour) are Indian time; both left out means now. Never in the future. */
export function weighedAt(body: Record<string, unknown>, now = new Date()): string {
  const date = String(body.date ?? '').trim(); const time = String(body.time ?? '').trim();
  if (!date && !time) return now.toISOString();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new MfgError('Enter the weighment date and time.');
  const at = new Date(`${date}T${time}:00+05:30`);
  if (Number.isNaN(at.getTime())) throw new MfgError('Enter a valid weighment date and time.');
  if (at.getTime() > now.getTime() + 5 * 60_000) throw new MfgError('The weighment time cannot be in the future.');
  return at.toISOString();
}

/** Gate weighment. Which weight it is (tare or gross) follows the direction and the stage: dispatch = tare then gross, purchase = gross then tare. */
export async function recordWeight(unit: string, userId: string, userName: string, id: number, body: Record<string, unknown>) {
  const t = await own(unit, id);
  const direction = String(t.direction) as Direction;
  const stage = String(t.stage) as Stage;
  const step: Step = stage === 'at_gate' ? 'first_weight' : 'second_weight';
  need(t, step);
  const kind = step === 'first_weight' ? firstWeight(direction) : secondWeight(direction);
  const kg = num(body.kg);
  if (!(kg > 0)) throw new MfgError(`Enter the ${kind} weight from the weighbridge.`);
  const at = weighedAt(body);
  const first = step === 'second_weight' ? String(kind === 'tare' ? t.gross_at : t.tare_at ?? '') : '';
  if (first && new Date(at).getTime() < new Date(first).getTime()) throw new MfgError('The second weighment cannot be earlier than the first.');
  const patch: Record<string, unknown> = { [`${kind}_kg`]: kg, [`${kind}_at`]: at, stage: stageAfter(step), signed_by: userName };
  if (step === 'second_weight') {
    const tare = kind === 'tare' ? kg : num(t.tare_kg); const gross = kind === 'gross' ? kg : num(t.gross_kg);
    try { patch.net_kg = netWeight(gross, tare); } catch (e) { throw new MfgError((e as Error).message); }
    const items = (await itemsOf([id])).get(id) ?? [];
    const reason = text(body.reason, 200);
    if (direction === 'dispatch') {
      // tare + what is loaded (trays of milk or pouches, products by KG) should come to the gross weight; the form shows the difference (green within 10 KG), a reason may be typed but is not required
      const expected = loadedKg(items, (await getNorms(unit)).vehicle_tray_kg);
      if (expected != null) {
        patch.expected_kg = expected; patch.diff_kg = r3(num(patch.net_kg) - expected);
        patch.reason = reason;
      }
    } else if (items.length > 0 && items.every((i) => i.uom === 'kg')) {
      const expected = r3(items.reduce((s, i) => s + i.qty, 0));
      patch.expected_kg = expected; patch.diff_kg = r3(num(patch.net_kg) - expected);
      const tol = await weighmentTolerance(unit);
      if (tol != null && Math.abs(num(patch.diff_kg)) > tol && !reason) throw new MfgError(`The net weight differs from the loaded weight by ${num(patch.diff_kg).toFixed(1)} KG. Give the reason.`);
      patch.reason = reason;
    }
  }
  const { data, error } = await supabase.from('mfg_vehicle_trips').update(patch).eq('dairy_unit_id', unit).eq('id', id).eq('stage', stage).select('id');
  if (error) throw new Error(error.message);
  if ((data ?? []).length === 0) throw new MfgError('This trip was just changed by someone else. Refresh and try again.');
  await audit(unit, 'vehicle_trip', id, kind, stage, String(patch.stage), userId, userName, { kg });
  return { id, weight: kind, net_kg: patch.net_kg ?? null };
}

/** Routes / parties used before (the entry form's drop-down); a new one typed at entry joins the list by being used. */
export async function listRoutes(unit: string, direction: Direction): Promise<string[]> {
  const { data, error } = await supabase.from('mfg_vehicle_trips').select('party').eq('dairy_unit_id', unit).eq('direction', direction).order('id', { ascending: false }).limit(1000);
  if (error) throw new Error(error.message);
  const seen = new Map<string, string>();
  for (const r of data ?? []) { const p = String(r.party ?? '').trim(); if (p && !seen.has(p.toLowerCase())) seen.set(p.toLowerCase(), p); }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export interface ItemBody { product_id: unknown; qty?: unknown; trays?: unknown }
export interface TrayProduct { id: number; name: string; unit: string; mode: 'tray' | 'qty'; per_tray: number | null; per_tray_unit: 'pouches' | 'L' | null; tray_kg: number | null }

/**
 * Products a vehicle can carry. Dispatch: pouch products (their pack template says how many pouches one tray holds: 24 of 500 ml, 60 of 200 ml)
 * and milk products in litres (one tray = 12 L) are loaded by tray count; other products counted in Nos or KG by quantity.
 */
export async function loadableProducts(unit: string, direction: Direction): Promise<TrayProduct[]> {
  const { data: prods, error } = await supabase.from('production_products').select('id, name, unit, kind, is_active, sort_order').eq('dairy_unit_id', unit).not('kind', 'is', null).eq('is_active', true).order('sort_order');
  if (error) throw new Error(error.message);
  const { data: tpls, error: te } = await supabase.from('mfg_pack_templates').select('pack_product_id, pouches_per_crate').eq('dairy_unit_id', unit);
  if (te) throw new Error(te.message);
  const perCrate = new Map((tpls ?? []).map((t) => [Number(t.pack_product_id), Number(t.pouches_per_crate)]));
  const norms = await getNorms(unit);
  const out: TrayProduct[] = [];
  for (const p of prods ?? []) {
    const unitOf = String(p.unit).toLowerCase();
    const base = { id: Number(p.id), name: String(p.name), unit: String(p.unit) };
    if (direction === 'dispatch' && perCrate.has(base.id) && perCrate.get(base.id)! > 0) out.push({ ...base, mode: 'tray', per_tray: perCrate.get(base.id)!, per_tray_unit: 'pouches', tray_kg: trayWeightKg(1, norms.vehicle_tray_kg) });
    else if (direction === 'dispatch' && unitOf === 'l' && p.kind === 'milk_variant') out.push({ ...base, mode: 'tray', per_tray: norms.vehicle_tray_litres, per_tray_unit: 'L', tray_kg: trayWeightKg(1, norms.vehicle_tray_kg) });
    else if (unitOf !== 'l') out.push({ ...base, mode: 'qty', per_tray: null, per_tray_unit: null, tray_kg: null });
  }
  return out;
}

const readCrates = (v: unknown) => {
  const crates = v == null || v === '' ? null : Number(v);
  if (crates != null && (!Number.isInteger(crates) || crates < 0)) throw new MfgError('The number of crates must be a whole number.');
  return crates;
};

/** Checks what is loaded / received against the stock in `bal` and works out the stock rows it posts. Writes nothing. */
export async function planLoading(unit: string, userId: string, t: Row, body: { items?: ItemBody[]; crates?: unknown }, date: string, bal: Awaited<ReturnType<typeof stockBalances>>) {
  const id = Number(t.id);
  const direction = String(t.direction) as Direction;
  const raw = body.items ?? [];
  let crates = readCrates(body.crates);
  if (raw.length === 0 && !(crates != null && crates > 0)) throw new MfgError(direction === 'dispatch' ? 'Add what was loaded, or the number of crates.' : 'Add what was received.');
  const ids = raw.map((i) => Number(i.product_id));
  if (new Set(ids).size !== ids.length) throw new MfgError('A product is listed twice.');
  const { data: prods, error } = await supabase.from('production_products').select('id, name, unit, kind, is_active').eq('dairy_unit_id', unit).in('id', ids);
  if (error) throw new Error(error.message);
  const by = new Map((prods ?? []).map((p) => [Number(p.id), p]));
  const loadable = new Map((await loadableProducts(unit, direction)).map((p) => [p.id, p]));
  const items = raw.map((i) => {
    const p = by.get(Number(i.product_id));
    if (!p || !p.kind) throw new MfgError('Choose a product that is tracked in stock.');
    if (!p.is_active) throw new MfgError(`${p.name} is switched off for this unit. Turn it on in Products first.`);
    const unitOf = String(p.unit).toLowerCase();
    const lp = loadable.get(Number(p.id));
    if (!lp) throw new MfgError(unitOf === 'l' ? `${p.name} is counted in litres. Milk is sent through Transfer to Other Dairy; here use products counted in Nos or KG.` : `${p.name} cannot be loaded on a vehicle.`);
    if (lp.mode === 'tray') {
      const trays = num(i.trays);
      if (!(trays > 0) || trays !== Math.round(trays)) throw new MfgError(`Enter the number of trays of ${p.name} (a whole number).`);
      const qty = r3(trays * (lp.per_tray as number));
      return { product_id: Number(p.id), name: String(p.name), qty, uom: lp.per_tray_unit === 'L' ? 'l' : 'nos', trays };
    }
    const qty = num(i.qty);
    if (!(qty > 0)) throw new MfgError(`Enter the quantity of ${p.name}.`);
    if (unitOf === 'nos' && qty !== Math.round(qty)) throw new MfgError(`${p.name} is counted in whole Nos.`);
    return { product_id: Number(p.id), name: String(p.name), qty, uom: unitOf === 'nos' ? 'nos' : 'kg', trays: null as number | null };
  });
  // the crates of a marketing vehicle are its trays
  if (crates == null && items.some((i) => i.trays != null)) crates = items.reduce((a, i) => a + (i.trays ?? 0), 0);
  const sign = direction === 'dispatch' ? -1 : 1;
  // pouches loaded on a vehicle are packed milk when the unit takes the packing milk from the loading (Unit Setup)
  const packNorm = direction === 'dispatch' ? (await getNorms(unit)).vehicle_packs_milk === 1 : false;
  const packTpl = new Map<number, { milk_product_id: number; pack_ml: number; pouches_per_crate: number }>();
  if (packNorm) {
    const { data: tp, error: tpe } = await supabase.from('mfg_pack_templates').select('pack_product_id, milk_product_id, pack_ml, pouches_per_crate').eq('dairy_unit_id', unit);
    if (tpe) throw new Error(tpe.message);
    for (const t2 of tp ?? []) packTpl.set(Number(t2.pack_product_id), { milk_product_id: Number(t2.milk_product_id), pack_ml: num(t2.pack_ml), pouches_per_crate: Number(t2.pouches_per_crate) });
  }
  const isPacked = (i: { product_id: number; uom: string }) => packNorm && i.uom === 'nos' && packTpl.has(i.product_id);
  const { data: st } = await supabase.from('mfg_settings').select('allow_negative_stock').eq('dairy_unit_id', unit).maybeSingle();
  const check = direction === 'dispatch' && !st?.allow_negative_stock;
  const settings = await getSettings(unit);
  if (direction === 'dispatch') {
    if (check) {
      // the milk of the packed pouches has to be in stock (the pouches themselves are made by this loading)
      const milkNeed = new Map<number, number>();
      for (const i of items) if (isPacked(i)) { const t2 = packTpl.get(i.product_id)!; milkNeed.set(t2.milk_product_id, (milkNeed.get(t2.milk_product_id) ?? 0) + (i.qty * t2.pack_ml) / 1000); }
      for (const [pid, need] of milkNeed) {
        const have = bal.find((r) => r.product_id === pid)?.qty_l ?? 0;
        if (have - need < -0.001) throw new MfgError(`Not enough ${bal.find((r) => r.product_id === pid)?.name ?? 'milk'} in stock to pack these pouches (${Math.round(have)} Lit available, ${Math.round(need)} Lit needed).`);
      }
      for (const i of items) {
        if (isPacked(i)) continue;
        const b = bal.find((r) => r.product_id === i.product_id);
        const have = i.uom === 'nos' ? b?.qty_nos ?? 0 : i.uom === 'l' ? b?.qty_l ?? 0 : b?.qty_kg ?? 0;
        if (have - i.qty < -0.001) throw new MfgError(`Not enough ${i.name} in stock (${Math.round(have)} ${i.uom === 'nos' ? 'Nos' : i.uom === 'l' ? 'Lit' : 'KG'} available).`);
      }
    }
  }
  const ledger = items.flatMap((i) => {
    if (isPacked(i)) {
      const t2 = packTpl.get(i.product_id)!;
      const m = bal.find((r) => r.product_id === t2.milk_product_id);
      const avg = { qty_kg: m?.qty_kg ?? 0, qty_l: m?.qty_l ?? 0, qty_nos: m?.qty_nos ?? 0, kg_fat: m?.kg_fat ?? 0, kg_snf: m?.kg_snf ?? 0 };
      return vehiclePackRows(`${t.trip_no}`, { pack_product_id: i.product_id, milk_product_id: t2.milk_product_id, pack_ml: t2.pack_ml, pouches: i.qty, pouches_per_crate: t2.pouches_per_crate }, avg)
        .map((r) => ({ dairy_unit_id: unit, entry_date: date, doc_type: 'vehicle_trip', doc_id: id, created_by: Number(userId), ...r, note: `${t.trip_no} ${t.vehicle_no}` }));
    }
    const base = { dairy_unit_id: unit, entry_date: date, product_id: i.product_id, movement_type: direction === 'dispatch' ? 'DISPATCH' : 'RECEIPT', doc_type: 'vehicle_trip', doc_id: id, note: `${t.trip_no} ${t.vehicle_no}`, created_by: Number(userId) };
    if (i.uom === 'l') {
      // milk leaves at the fat and SNF of what is in stock, so the percentages of the rest do not change
      const b = bal.find((r) => r.product_id === i.product_id);
      const e = stockEntry('L', i.qty, b?.fat_pct ?? 0, b?.snf_pct ?? 0, direction === 'dispatch' ? 'out' : 'in', settings);
      return [{ ...base, qty_kg: e.qty_kg, kg_fat: e.kg_fat, kg_snf: e.kg_snf, qty_l: e.qty_l, qty_nos: 0 }];
    }
    return [{ ...base, qty_kg: i.uom === 'kg' ? sign * i.qty : 0, kg_fat: 0, kg_snf: 0, qty_l: null, qty_nos: i.uom === 'nos' ? sign * i.qty : 0 }];
  });
  return { items, crates, ledger };
}

/** Production step: what was loaded (dispatch) or received (purchase). Stock is posted here, out for dispatch and in for purchase. */
export async function completeProduction(unit: string, userId: string, userName: string, id: number, body: { items?: ItemBody[]; date?: string; crates?: unknown }) {
  const t = await own(unit, id);
  need(t, 'production');
  const date = DATE_RE.test(String(body.date ?? '')) ? String(body.date) : todayIst();
  await assertDayOpen(unit, date);
  const { items, crates, ledger } = await planLoading(unit, userId, t, body, date, await stockBalances(unit));
  // claim the stage first so a double click cannot post twice
  const { data: claimed, error: ce } = await supabase.from('mfg_vehicle_trips').update({ stage: 'production_done', production_at: new Date().toISOString(), production_by: Number(userId), crates }).eq('dairy_unit_id', unit).eq('id', id).eq('stage', 'first_weighed').select('id');
  if (ce) throw new Error(ce.message);
  if ((claimed ?? []).length === 0) throw new MfgError('This trip was just changed by someone else. Refresh and try again.');
  try {
    if (items.length > 0) {
      const { error: ie } = await supabase.from('mfg_vehicle_trip_items').insert(items.map((i) => ({ trip_id: id, product_id: i.product_id, qty: i.qty, uom: i.uom, trays: i.trays })));
      if (ie) throw new Error(ie.message);
      const { error: le } = await supabase.from('mfg_stock_ledger').insert(ledger);
      if (le) throw new Error(le.message);
    }
  } catch (e) {
    await supabase.from('mfg_vehicle_trip_items').delete().eq('trip_id', id);
    await supabase.from('mfg_vehicle_trips').update({ stage: 'first_weighed', production_at: null, production_by: null, crates: null }).eq('id', id);
    throw e;
  }
  await audit(unit, 'vehicle_trip', id, 'production', 'first_weighed', 'production_done', userId, userName, { items: items.length });
  return { id };
}

export async function vehicleOut(unit: string, userId: string, userName: string, id: number) {
  const t = await own(unit, id);
  need(t, 'out');
  if (!t.gate_pass_no) throw new MfgError('Issue the gate pass before the vehicle goes out.');
  const { error } = await supabase.from('mfg_vehicle_trips').update({ stage: 'out', out_at: new Date().toISOString() }).eq('dairy_unit_id', unit).eq('id', id).eq('stage', 'second_weighed');
  if (error) throw new Error(error.message);
  await audit(unit, 'vehicle_trip', id, 'out', 'second_weighed', 'out', userId, userName);
  return { id };
}

/**
 * Gate pass of a vehicle that has both weighments: a loaded dispatch vehicle, or a purchase vehicle leaving after unloading. Takes the next number of the
 * shared gate pass sequence; one pass per trip. A purchase that already went out without one can still be given its pass.
 */
export async function issueGatePass(unit: string, userId: string, userName: string, id: number) {
  const t = await own(unit, id);
  if (t.gate_pass_no) throw new MfgError(`Gate pass ${t.gate_pass_no} is already issued for this vehicle.`);
  const late = String(t.direction) === 'purchase' && String(t.stage) === 'out';
  if (!late) need(t, 'gate_pass');
  const stage = late ? 'out' : 'second_weighed';
  const no = await getNextGatePassNo();
  const { data, error } = await supabase.from('mfg_vehicle_trips').update({ gate_pass_no: no, gate_pass_at: new Date().toISOString(), gate_pass_by: userName }).eq('dairy_unit_id', unit).eq('id', id).eq('stage', stage).is('gate_pass_no', null).select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new MfgError('A gate pass was just issued for this vehicle. Refresh the list.');
  await audit(unit, 'vehicle_trip', id, 'gate_pass', stage, stage, userId, userName, { gate_pass_no: no });
  return { id, gate_pass_no: no };
}

/** The crates the vehicle brought back. It can be entered again to correct it, or when more come back later. */
export async function returnCrates(unit: string, userId: string, userName: string, id: number, body: Record<string, unknown>) {
  const t = await own(unit, id);
  const account = crateAccount({ direction: String(t.direction), stage: String(t.stage), crates: t.crates == null ? null : Number(t.crates), returned: null, savedRate: null }, (await getNorms(unit)).vehicle_crate_penalty_rs);
  if (!account) throw new MfgError('This trip did not take any crates out.');
  const returned = String(body.returned ?? '').trim() === '' ? NaN : Number(body.returned);
  if (!Number.isInteger(returned) || returned < 0 || returned > account.crates_sent) throw new MfgError(`Enter the crates returned, from 0 to ${account.crates_sent}.`);
  const rate = t.crate_penalty_rs == null || num(t.crate_penalty_rs) === 0 ? account.crate_rate : num(t.crate_penalty_rs);
  const { error } = await supabase.from('mfg_vehicle_trips').update({ crates_returned: returned, crates_returned_at: new Date().toISOString(), crates_returned_by: userName, crate_penalty_rs: rate > 0 ? rate : null }).eq('dairy_unit_id', unit).eq('id', id);
  if (error) throw new Error(error.message);
  await audit(unit, 'vehicle_trip', id, 'crates_returned', String(t.crates_returned ?? ''), String(returned), userId, userName, { sent: account.crates_sent, rate, changes: [{ field: 'crates_returned', from: String(t.crates_returned ?? '-'), to: String(returned) }] });
  return { id };
}

/** Only a vehicle that has not been loaded / unloaded yet can be cancelled (nothing is posted before that). */
export async function cancelTrip(unit: string, userId: string, userName: string, id: number) {
  const t = await own(unit, id);
  const stage = String(t.stage);
  if (stage !== 'at_gate' && stage !== 'first_weighed') throw new MfgError('Stock has already been posted for this trip, so it cannot be cancelled.');
  const { error } = await supabase.from('mfg_vehicle_trips').update({ stage: 'cancelled' }).eq('dairy_unit_id', unit).eq('id', id).eq('stage', stage);
  if (error) throw new Error(error.message);
  await audit(unit, 'vehicle_trip', id, 'cancel', stage, 'cancelled', userId, userName);
  return { id };
}
