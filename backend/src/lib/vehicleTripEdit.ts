/** Corrections to a marketing vehicle trip after a step is done. Every change is logged with the old and the new value. */
import { supabase } from '../supabase';
import { MfgError, assertDayOpen, audit } from './mfgStore';
import { stockBalances } from './mfgBatchStore';
import { weighmentTolerance } from './mfgPackStore';
import { DATE_RE, num, r3 } from './common';
import { getNorms } from './unitNorms';
import { itemsOf, loadedKg, own, planLoading, weighedAt, type ItemBody, type TripItem } from './vehicleTripStore';
import { netWeight } from './vehicleTrip';
import { changes, reversalRows, type Change, type PostedRow } from './vehicleTripChange';
import type { Row } from './json';

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max) || null;
/** Date and 24-hour time in India, as the edit form shows them. */
const ist = (v: unknown) => (v ? new Date(new Date(String(v)).getTime() + 330 * 60_000).toISOString().slice(0, 16).replace('T', ' ') : null);
const open = (t: Row) => { if (String(t.stage) === 'cancelled') throw new MfgError('A cancelled trip cannot be edited.'); };

/** Saves the patch only if nobody else changed the trip since it was read (two saves cannot both post stock). */
async function claim(unit: string, t: Row, patch: Record<string, unknown>, userName: string) {
  let q = supabase.from('mfg_vehicle_trips').update({ ...patch, edited_at: new Date().toISOString(), edited_by: userName }).eq('dairy_unit_id', unit).eq('id', Number(t.id)).eq('stage', String(t.stage));
  q = t.edited_at ? q.eq('edited_at', String(t.edited_at)) : q.is('edited_at', null);
  const { data, error } = await q.select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new MfgError('This trip was just changed by someone else. Refresh and try again.');
}
const log = (unit: string, t: Row, action: string, list: Change[], userId: string, userName: string) =>
  audit(unit, 'vehicle_trip', Number(t.id), action, String(t.stage), String(t.stage), userId, userName, { changes: list });

/** Entry details: date, vehicle, driver, party, purpose. */
export async function editEntry(unit: string, userId: string, userName: string, id: number, body: Record<string, unknown>) {
  const t = await own(unit, id); open(t);
  const vehicle = String(body.vehicle_no ?? '').trim().toUpperCase().replace(/\s+/g, ' ').slice(0, 20);
  if (vehicle.length < 4) throw new MfgError('Enter the vehicle number.');
  const phone = String(body.driver_phone ?? '').trim();
  if (phone && !/^\d{10}$/.test(phone)) throw new MfgError('The driver mobile number must be 10 digits.');
  if (!DATE_RE.test(String(body.entry_date ?? ''))) throw new MfgError('Choose the date.');
  const patch = { entry_date: String(body.entry_date), vehicle_no: vehicle, driver: text(body.driver, 60), driver_phone: phone || null, party: text(body.party, 100), purpose: text(body.purpose, 200) };
  const list = changes(t, patch);
  if (!list.length) return { id, changed: 0 };
  if (vehicle !== t.vehicle_no && String(t.stage) !== 'out') {
    const { data, error } = await supabase.from('mfg_vehicle_trips').select('id').eq('dairy_unit_id', unit).eq('vehicle_no', vehicle).neq('id', id).not('stage', 'in', '(out,cancelled)').limit(1);
    if (error) throw new Error(error.message);
    if (data?.length) throw new MfgError(`Vehicle ${vehicle} is already inside.`);
  }
  await claim(unit, t, patch, userName);
  await log(unit, t, 'edit_entry', list, userId, userName);
  return { id, changed: list.length };
}

/** The recorded weights and their times; the net and the difference are worked out again. */
export async function editWeights(unit: string, userId: string, userName: string, id: number, body: Record<string, unknown>) {
  const t = await own(unit, id); open(t);
  const patch: Record<string, unknown> = {};
  const before: Record<string, unknown> = {}; const after: Record<string, unknown> = {};
  for (const kind of ['tare', 'gross'] as const) {
    if (t[`${kind}_kg`] == null) continue;
    const given = (body[kind] ?? {}) as Record<string, unknown>;
    const kg = num(given.kg);
    if (!(kg > 0)) throw new MfgError(`Enter the ${kind} weight.`);
    const at = weighedAt(given);
    const moved = ist(at) !== ist(t[`${kind}_at`]);
    patch[`${kind}_kg`] = kg; patch[`${kind}_at`] = moved ? at : t[`${kind}_at`];
    before[`${kind}_kg`] = num(t[`${kind}_kg`]); after[`${kind}_kg`] = kg;
    before[`${kind}_at`] = ist(t[`${kind}_at`]); after[`${kind}_at`] = ist(patch[`${kind}_at`]);
  }
  if (!Object.keys(patch).length) throw new MfgError('This vehicle has not been weighed yet.');
  const dispatch = String(t.direction) === 'dispatch';
  if (patch.tare_kg != null && patch.gross_kg != null) {
    const [first, second] = dispatch ? [patch.tare_at, patch.gross_at] : [patch.gross_at, patch.tare_at];
    if (new Date(String(second)).getTime() < new Date(String(first)).getTime()) throw new MfgError('The second weighment cannot be earlier than the first.');
    try { patch.net_kg = netWeight(num(patch.gross_kg), num(patch.tare_kg)); } catch (e) { throw new MfgError((e as Error).message); }
    if (t.expected_kg != null) patch.diff_kg = r3(num(patch.net_kg) - num(t.expected_kg));
    const reason = text(body.reason, 200) ?? (t.reason as string) ?? null;
    if (!dispatch && patch.diff_kg != null) {
      const tol = await weighmentTolerance(unit);
      if (tol != null && Math.abs(num(patch.diff_kg)) > tol && !reason) throw new MfgError(`The net weight differs from the loaded weight by ${num(patch.diff_kg).toFixed(1)} KG. Give the reason.`);
    }
    patch.reason = reason;
    before.net_kg = t.net_kg == null ? null : num(t.net_kg); after.net_kg = patch.net_kg;
    before.reason = t.reason; after.reason = reason;
  }
  const list = changes(before, after);
  if (!list.length) return { id, changed: 0 };
  await claim(unit, t, patch, userName);
  await log(unit, t, 'edit_weight', list, userId, userName);
  return { id, changed: list.length };
}

const loadText = (items: Array<Pick<TripItem, 'product' | 'qty' | 'uom' | 'trays'>>) =>
  items.map((i) => `${i.product} ${i.trays != null ? `${i.trays} trays` : `${i.qty} ${i.uom === 'nos' ? 'Nos' : 'KG'}`}`).sort().join(', ');

/** What was loaded / received and the crates. The earlier stock rows are reversed on their own date and the new ones posted on it. */
export async function editLoading(unit: string, userId: string, userName: string, id: number, body: { items?: ItemBody[]; crates?: unknown }) {
  const t = await own(unit, id); open(t);
  if (!['production_done', 'second_weighed', 'out'].includes(String(t.stage))) throw new MfgError('This vehicle has not been loaded yet.');
  const { data: posted, error } = await supabase.from('mfg_stock_ledger').select('product_id, movement_type, entry_date, qty_kg, kg_fat, kg_snf, qty_l, qty_nos')
    .eq('dairy_unit_id', unit).eq('doc_type', 'vehicle_trip').eq('doc_id', id).order('id');
  if (error) throw new Error(error.message);
  const rows = (posted ?? []) as PostedRow[];
  const date = rows[0]?.entry_date ?? String(ist(t.production_at ?? t.entered_at)).slice(0, 10);
  const undo = reversalRows(rows);
  // the stock as it would be had this trip not been loaded
  const bal = (await stockBalances(unit)).map((b) => {
    const mine = undo.filter((u) => u.product_id === b.product_id);
    const sum = (k: 'qty_kg' | 'kg_fat' | 'kg_snf' | 'qty_l' | 'qty_nos') => b[k] + mine.reduce((a, u) => a + u[k], 0);
    const [qty_kg, kg_fat, kg_snf] = [sum('qty_kg'), sum('kg_fat'), sum('kg_snf')];
    return { ...b, qty_kg, kg_fat, kg_snf, qty_l: sum('qty_l'), qty_nos: sum('qty_nos'), fat_pct: qty_kg ? (kg_fat / qty_kg) * 100 : 0, snf_pct: qty_kg ? (kg_snf / qty_kg) * 100 : 0 };
  });
  const old = (await itemsOf([id])).get(id) ?? [];
  const plan = await planLoading(unit, userId, t, body, date, bal);
  const newLoad = loadText(plan.items.map((i) => ({ product: i.name, qty: i.qty, uom: i.uom, trays: i.trays })));
  const itemsChanged = loadText(old) !== newLoad;
  const list = changes({ load: loadText(old), crates: t.crates }, { load: newLoad, crates: plan.crates });
  if (!list.length) return { id, changed: 0 };
  if (t.crates_returned != null && Number(t.crates_returned) > (plan.crates ?? 0)) throw new MfgError(`${t.crates_returned} crates are already entered as returned. Correct the return first.`);
  const allowNegative = (await supabase.from('mfg_settings').select('allow_negative_stock').eq('dairy_unit_id', unit).maybeSingle()).data?.allow_negative_stock;
  // a purchase cannot be reduced below what has already been used
  if (itemsChanged && String(t.direction) === 'purchase' && !allowNegative) {
    for (const u of undo) {
      const b = bal.find((x) => x.product_id === u.product_id);
      const back = plan.ledger.filter((r) => r.product_id === u.product_id);
      const left = (k: 'qty_kg' | 'qty_nos') => num(b?.[k]) + back.reduce((a, r) => a + num(r[k]), 0);
      if (left('qty_kg') < -0.001 || left('qty_nos') < -0.001) throw new MfgError('The quantity cannot be reduced: the stock has already been used.');
    }
  }
  const patch: Record<string, unknown> = { crates: plan.crates };
  const items: TripItem[] = plan.items.map((i) => ({ product_id: i.product_id, product: i.name, qty: i.qty, uom: i.uom, trays: i.trays }));
  if (itemsChanged && String(t.direction) === 'dispatch' && t.net_kg != null) {
    const expected = loadedKg(items, (await getNorms(unit)).vehicle_tray_kg);
    patch.expected_kg = expected; patch.diff_kg = expected == null ? null : r3(num(t.net_kg) - expected);
  }
  if (itemsChanged) await assertDayOpen(unit, date);
  await claim(unit, t, patch, userName);
  if (itemsChanged) {
    const insert = (list2: TripItem[]) => (list2.length ? supabase.from('mfg_vehicle_trip_items').insert(list2.map((i) => ({ trip_id: id, product_id: i.product_id, qty: i.qty, uom: i.uom, trays: i.trays }))) : Promise.resolve({ error: null }));
    const reversal = undo.map((u) => ({ ...u, dairy_unit_id: unit, doc_type: 'vehicle_trip', doc_id: id, note: `${t.trip_no} ${t.vehicle_no} (changed)`, created_by: Number(userId) }));
    const { error: de } = await supabase.from('mfg_vehicle_trip_items').delete().eq('trip_id', id);
    if (de) throw new Error(de.message);
    const { error: ie } = await insert(items);
    // one insert: the reversal and the new rows are posted together or not at all
    const { error: le } = ie ? { error: ie } : await supabase.from('mfg_stock_ledger').insert([...reversal, ...plan.ledger]);
    if (le) {
      await supabase.from('mfg_vehicle_trip_items').delete().eq('trip_id', id);
      await insert(old);
      await supabase.from('mfg_vehicle_trips').update({ crates: t.crates, expected_kg: t.expected_kg, diff_kg: t.diff_kg }).eq('dairy_unit_id', unit).eq('id', id);
      throw new Error(le.message);
    }
  }
  await log(unit, t, 'edit_loading', list, userId, userName);
  return { id, changed: list.length };
}

/** The time the vehicle went out. */
export async function editOut(unit: string, userId: string, userName: string, id: number, body: Record<string, unknown>) {
  const t = await own(unit, id);
  if (String(t.stage) !== 'out') throw new MfgError('This vehicle has not gone out yet.');
  if (!body.date || !body.time) throw new MfgError('Enter the date and time the vehicle went out.');
  const at = weighedAt(body);
  if (ist(at) === ist(t.out_at)) return { id, changed: 0 };
  const last = [t.tare_at, t.gross_at].filter(Boolean).map((v) => new Date(String(v)).getTime());
  if (last.length && new Date(at).getTime() < Math.max(...last) - 60_000) throw new MfgError('The vehicle cannot go out before its last weighment.');
  await claim(unit, t, { out_at: at }, userName);
  await log(unit, t, 'edit_out', changes({ out_at: ist(t.out_at) }, { out_at: ist(at) }), userId, userName);
  return { id, changed: 1 };
}

/** Every step and every change of one trip, newest first. */
export async function tripHistory(unit: string, id: number) {
  await own(unit, id);
  const { data, error } = await supabase.from('mfg_audit_log').select('id, action, user_name, at, details').eq('dairy_unit_id', unit).eq('doc_type', 'vehicle_trip').eq('doc_id', id).order('id', { ascending: false }).limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ id: Number(r.id), action: String(r.action), user: String(r.user_name ?? ''), at: String(r.at), changes: ((r.details as { changes?: Change[] } | null)?.changes ?? []) }));
}
