import { supabase } from '../supabase';
import { postingError } from './stockMessage';
import { MfgError, assertDayOpen, audit, getSettings } from './mfgStore';
import { DATE_RE, num } from './common';
import { getNorms } from './unitNorms';
import { sepCalc, sepRows, type CreamLot, type SepInput } from './mfgSeparation';
import { stockBalances } from './mfgBatchStore';
import type { Row } from './json';

const MAX_LOTS = 5;

function lotsOf(v: unknown): CreamLot[] {
  const list = Array.isArray(v) ? v : [];
  return list.slice(0, MAX_LOTS).map((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    // the cream SNF is always the formula (100 - fat) / 11, like the plant sheet: a typed value is not used
    return { litres: num(o.litres), fat_pct: num(o.fat_pct), snf_pct: null };
  }).filter((l) => l.litres > 0);
}
const inputOf = (b: Record<string, unknown>): SepInput => ({ milk_l: num(b.milk_l), milk_fat_pct: num(b.milk_fat_pct), milk_snf_pct: num(b.milk_snf_pct), cream: lotsOf(b.cream_lots) });

/** Whole Milk, Skim Milk and Cream product ids of the unit. */
async function productIds(unit: string) {
  const { data, error } = await supabase.from('production_products').select('id, code').eq('dairy_unit_id', unit).in('code', ['WHOLE_MILK', 'SKIM_MILK', 'CREAM']);
  if (error) throw new Error(error.message);
  const by = new Map((data ?? []).map((p: Row) => [String(p.code), Number(p.id)]));
  const milk = by.get('WHOLE_MILK'); const skim = by.get('SKIM_MILK'); const cream = by.get('CREAM');
  if (!milk || !skim || !cream) throw new MfgError('Whole Milk, Skim Milk and Cream must be set up as products.');
  return { milk, skim, cream };
}

/** Whole Milk in stock: litres and the fat / SNF % of the stock (from Milk ACK and the Stock page), used to fill the form. */
export async function separationDefaults(unit: string) {
  const w = (await stockBalances(unit)).find((r) => r.code === 'WHOLE_MILK');
  return { milk_l: w?.qty_l ?? 0, milk_fat_pct: w && w.qty_kg > 0 ? Math.round(w.fat_pct * 100) / 100 : null, milk_snf_pct: w && w.qty_kg > 0 ? Math.round(w.snf_pct * 100) / 100 : null };
}

export async function previewSeparation(unit: string, body: Record<string, unknown>) {
  return sepCalc(inputOf(body), await getSettings(unit), await getNorms(unit));
}

export async function listSeparations(unit: string) {
  const { data, error } = await supabase.from('mfg_separations').select('*').eq('dairy_unit_id', unit).order('id', { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: Row) => ({ ...r, id: Number(r.id) }));
}

export async function saveSeparation(unit: string, userId: string, userName: string, id: number | null, body: Record<string, unknown>) {
  if (!DATE_RE.test(String(body.entry_date ?? ''))) throw new MfgError('Choose the date.');
  const i = inputOf(body);
  const c = sepCalc(i, await getSettings(unit));
  if (c.errors.length > 0) throw new MfgError(c.errors[0]);
  const row = {
    dairy_unit_id: unit, entry_date: body.entry_date, milk_l: i.milk_l, milk_fat_pct: i.milk_fat_pct, milk_snf_pct: i.milk_snf_pct, cream_lots: i.cream,
    milk_kg: c.milk_kg, milk_kg_fat: c.milk_kg_fat, milk_kg_snf: c.milk_kg_snf, cream_l: c.cream_l, cream_kg: c.cream_kg, cream_kg_fat: c.cream_kg_fat, cream_kg_snf: c.cream_kg_snf,
    skim_l: c.skim_l, skim_kg: c.skim_kg, skim_kg_fat: c.skim_kg_fat, skim_kg_snf: c.skim_kg_snf, remarks: String(body.remarks ?? '').trim().slice(0, 300) || null,
  };
  if (id) {
    const { data: cur } = await supabase.from('mfg_separations').select('status').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
    if (!cur) throw new MfgError('Separation not found', 404);
    if (cur.status !== 'open') throw new MfgError('A confirmed separation cannot be changed.');
    const { error } = await supabase.from('mfg_separations').update(row).eq('id', id).eq('dairy_unit_id', unit);
    if (error) throw new Error(error.message);
    await audit(unit, 'separation', id, 'edit', 'open', 'open', userId, userName);
    return { id, ...c };
  }
  const { data, error } = await supabase.from('mfg_separations').insert({ ...row, created_by: Number(userId) }).select('id').single();
  if (error) throw new Error(error.message);
  await audit(unit, 'separation', data.id, 'create', null, 'open', userId, userName);
  return { id: Number(data.id), ...c };
}

export async function confirmSeparation(unit: string, userId: string, userName: string, id: number) {
  const { data: r } = await supabase.from('mfg_separations').select('*').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
  if (!r) throw new MfgError('Separation not found', 404);
  if (r.status === 'confirmed') return { id, already: true };
  await assertDayOpen(unit, String(r.entry_date));
  const c = sepCalc(inputOf(r), await getSettings(unit));
  if (c.errors.length > 0) throw new MfgError(c.errors[0]);
  const rows = sepRows(String(r.sep_no), c, await productIds(unit));
  const { error } = await supabase.rpc('mfg_post_doc', { p: { dairy_unit_id: Number(unit), doc_type: 'separation', doc_id: id, user_id: Number(userId), user_name: userName, date: String(r.entry_date), ledger: rows } });
  if (error) throw await postingError(unit, error, rows);
  return { id };
}
