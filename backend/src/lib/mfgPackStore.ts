import { supabase } from '../supabase';
import { postingError } from './stockMessage';
import { MfgError, assertDayOpen, audit } from './mfgStore';
import { stockBalances } from './mfgBatchStore';
import { dispatchCalc, dispatchRows, num, type StockAvg } from './mfgPack';
import { DATE_RE } from './common';
import type { Row } from './json';

const intOf = (v: unknown) => Math.max(0, Math.round(num(v)));

export interface Tpl { id: number; name: string; milk_product_id: number; pack_product_id: number; film_product_id: number | null; crate_product_id: number | null; pack_ml: number; pouches_per_crate: number; film_std_kg_per_1000: number | null }

export async function packTemplates(unit: string): Promise<Tpl[]> {
  const { data, error } = await supabase.from('mfg_pack_templates').select('*').eq('dairy_unit_id', unit).eq('is_active', true).order('id');
  if (error) throw new Error(error.message);
  const id = (v: unknown) => (v == null ? null : Number(v));
  return (data ?? []).map((t: Row) => ({ id: Number(t.id), name: String(t.name), milk_product_id: Number(t.milk_product_id), pack_product_id: Number(t.pack_product_id), film_product_id: id(t.film_product_id), crate_product_id: id(t.crate_product_id), pack_ml: num(t.pack_ml), pouches_per_crate: Number(t.pouches_per_crate), film_std_kg_per_1000: t.film_std_kg_per_1000 == null ? null : num(t.film_std_kg_per_1000) }));
}

export async function weighmentTolerance(unit: string): Promise<number | null> {
  const { data } = await supabase.from('mfg_settings').select('weighment_tolerance_kg').eq('dairy_unit_id', unit).maybeSingle();
  return data?.weighment_tolerance_kg == null ? null : num(data.weighment_tolerance_kg);
}
export async function setTolerance(unit: string, v: unknown) {
  const value = v === '' || v == null ? null : num(v);
  if (value != null && value < 0) throw new MfgError('The tolerance cannot be negative.');
  await supabase.from('mfg_settings').update({ weighment_tolerance_kg: value }).eq('dairy_unit_id', unit);
}

async function tplOf(unit: string, id: number) {
  const t = (await packTemplates(unit)).find((x) => x.id === id);
  if (!t) throw new MfgError('Choose the pack.');
  return t;
}
const avgOf = async (unit: string, productId: number): Promise<StockAvg> => {
  const b = (await stockBalances(unit)).find((r) => r.product_id === productId);
  return { qty_kg: b?.qty_kg ?? 0, qty_l: b?.qty_l ?? 0, qty_nos: b?.qty_nos ?? 0, kg_fat: b?.kg_fat ?? 0, kg_snf: b?.kg_snf ?? 0 };
};

// ---- dispatch ----
export async function listDispatches(unit: string) {
  const { data, error } = await supabase.from('mfg_dispatches').select('*').eq('dairy_unit_id', unit).order('id', { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: Row) => ({ ...r, id: Number(r.id), template_id: Number(r.template_id) }));
}

export async function saveDispatch(unit: string, userId: string, userName: string, id: number | null, body: Record<string, unknown>) {
  const t = await tplOf(unit, Number(body.template_id));
  if (!DATE_RE.test(String(body.entry_date ?? ''))) throw new MfgError('Choose the date.');
  const pouches = intOf(body.pouches);
  if (pouches <= 0) throw new MfgError('Enter the number of pouches.');
  const pack = await avgOf(unit, t.pack_product_id);
  const gross = body.gross_kg === '' || body.gross_kg == null ? null : num(body.gross_kg);
  const tare = body.tare_kg === '' || body.tare_kg == null ? null : num(body.tare_kg);
  if (gross != null && tare != null && tare > gross) throw new MfgError('Tare weight cannot be more than the gross weight.');
  const c = dispatchCalc(pouches, t.pack_ml / 1000, pack.qty_nos > 0 ? pack.qty_kg / pack.qty_nos : null, gross, tare, await weighmentTolerance(unit));
  const row = {
    dairy_unit_id: unit, entry_date: body.entry_date, template_id: t.id, vehicle_no: String(body.vehicle_no ?? '').trim().toUpperCase().slice(0, 20) || null,
    driver: String(body.driver ?? '').trim().slice(0, 60) || null, destination: String(body.destination ?? '').trim().slice(0, 100) || null, pouches,
    expected_kg: c.expected_kg, gross_kg: gross, tare_kg: tare, net_kg: c.net_kg, diff_kg: c.diff_kg,
    reason: String(body.reason ?? '').trim().slice(0, 200) || null, remarks: String(body.remarks ?? '').trim().slice(0, 300) || null,
  };
  if (id) {
    const { data: cur } = await supabase.from('mfg_dispatches').select('status').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
    if (!cur) throw new MfgError('Dispatch not found', 404);
    if (cur.status !== 'open') throw new MfgError('A confirmed dispatch cannot be changed.');
    const { error } = await supabase.from('mfg_dispatches').update(row).eq('id', id).eq('dairy_unit_id', unit);
    if (error) throw new Error(error.message);
    await audit(unit, 'dispatch', id, 'edit', 'open', 'open', userId, userName);
    return { id, ...c };
  }
  const { data, error } = await supabase.from('mfg_dispatches').insert({ ...row, created_by: Number(userId) }).select('id').single();
  if (error) throw new Error(error.message);
  await audit(unit, 'dispatch', data.id, 'create', null, 'open', userId, userName);
  return { id: Number(data.id), ...c };
}

export async function confirmDispatch(unit: string, userId: string, userName: string, id: number) {
  const { data: r } = await supabase.from('mfg_dispatches').select('*').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
  if (!r) throw new MfgError('Dispatch not found', 404);
  if (r.status === 'confirmed') return { id, already: true };
  await assertDayOpen(unit, String(r.entry_date));
  if (r.gross_kg == null || r.tare_kg == null) throw new MfgError('Enter the gross and tare weights from the weighbridge.');
  const tol = await weighmentTolerance(unit);
  if (tol != null && Math.abs(num(r.diff_kg)) > tol && !String(r.reason ?? '').trim()) throw new MfgError(`The net weight differs from the expected weight by ${num(r.diff_kg).toFixed(1)} KG. Give the reason.`);
  const t = await tplOf(unit, Number(r.template_id));
  let rows;
  try { rows = dispatchRows(r.dispatch_no, t.pack_product_id, Number(r.pouches), await avgOf(unit, t.pack_product_id)); } catch (e) { throw new MfgError((e as Error).message); }
  await postDoc(unit, userId, userName, 'dispatch', id, String(r.entry_date), rows);
  return { id };
}

async function postDoc(unit: string, userId: string, userName: string, type: 'dispatch', id: number, date: string, ledger: unknown[]) {
  const { error } = await supabase.rpc('mfg_post_doc', { p: { dairy_unit_id: Number(unit), doc_type: type, doc_id: id, user_id: Number(userId), user_name: userName, date, ledger } });
  if (error) throw await postingError(unit, error, ledger as Array<{ product_id: number; qty_l?: number | null }>);
}
