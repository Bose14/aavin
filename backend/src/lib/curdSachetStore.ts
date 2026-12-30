/**
 * Curd sachet production entries of a dairy unit (docs/curd-sachet-flow.md). An entry is a row of `mfg_process_charts` without a template:
 * it uses the curd milk issued (Sachet Curd Milk or another curd in stock), makes sachets of 100 g, 120 g and 500 g and uses film of each size. It is saved open,
 * checked (milk worked back from the sachets, film against the standard) and confirmed to move the stock (document type 'process',
 * posted atomically by mfg_post_doc). Sachets and film are ordinary products; the ones missing are added on first use.
 */
import { supabase } from '../supabase';
import { postingError } from './stockMessage';
import { MfgError, assertDayOpen, audit } from './mfgStore';
import { createProduct } from './mfgProductStore';
import { stockBalances } from './mfgBatchStore';
import { getNorms, type Norms } from './unitNorms';
import { DATE_RE, num } from './common';
import { SACHET_SIZES, curdMilkSources, sachetCalc, sachetRows, type MilkProduct, type SachetIds, type SachetLineIn, type SachetNorms } from './curdSachet';
import type { Row } from './json';

const sachetSpec = (g: number) => ({ code: `CURD_SACHET_${g}`, name: `Curd Sachet ${g} g`, kind: 'finished', unit: 'Nos' });
const filmSpec = (g: number) => ({ code: `CURD_FILM_${g}`, name: `Curd Film ${g} g`, kind: 'consumable', unit: 'Kg' });

export const normsOf = (n: Norms): SachetNorms => ({ sg: n.curd_sg, loss_pct: n.curd_process_loss_pct, film_g: { 100: n.curd_film_g_100, 120: n.curd_film_g_120, 500: n.curd_film_g_500 } });

async function productsOf(unit: string): Promise<MilkProduct[]> {
  const { data, error } = await supabase.from('production_products').select('id, code, name, kind, is_active').eq('dairy_unit_id', unit);
  if (error) throw new Error(error.message);
  return (data ?? []).map((p: Row) => ({ id: Number(p.id), code: String(p.code), name: String(p.name), kind: (p.kind as string | null) ?? null, is_active: p.is_active !== false }));
}
const byCode = (list: MilkProduct[]) => new Map(list.map((p) => [p.code, p]));

/**
 * The products the screen needs: the sachets and film of each size are added when missing; the curd must already be a product.
 * `milkId` is the curd the entry packs from; without it the Sachet Curd Milk (or the first curd) is used.
 */
async function ensureProducts(unit: string, userId: string, userName: string, milkId?: unknown) {
  let list = await productsOf(unit);
  const missing = SACHET_SIZES.flatMap((g) => [sachetSpec(g), filmSpec(g)]).filter((s) => !byCode(list).has(s.code));
  for (const s of missing) await createProduct(unit, userId, userName, s);
  if (missing.length > 0) list = await productsOf(unit);
  const have = byCode(list);
  const milks = curdMilkSources(list);
  if (milks.length === 0) throw new MfgError('Add the Sachet Curd Milk product in Products first.');
  const milk = milkId == null || milkId === '' ? milks[0] : milks.find((m) => m.id === Number(milkId));
  if (!milk) throw new MfgError('Choose the curd to pack from.');
  const ids: SachetIds = { milk: milk.id, sachet: {}, film: {} };
  const names: Record<number, { sachet: string; film: string }> = {};
  for (const g of SACHET_SIZES) {
    const s = have.get(sachetSpec(g).code); const f = have.get(filmSpec(g).code);
    if (!s || !f) throw new MfgError('The sachet and film products could not be set up.');
    ids.sachet[g] = s.id; ids.film[g] = f.id; names[g] = { sachet: s.name, film: f.name };
  }
  return { ids, names, milks };
}

export async function curdSetup(unit: string, userId: string, userName: string) {
  const { ids, names, milks } = await ensureProducts(unit, userId, userName);
  const norms = normsOf(await getNorms(unit));
  const bal = await stockBalances(unit);
  return {
    milks: milks.map((m) => ({ id: m.id, name: m.name, stock_l: bal.find((b) => b.product_id === m.id)?.qty_l ?? 0 })),
    sizes: SACHET_SIZES.map((g) => ({ size_g: g, sachet_id: ids.sachet[g], sachet_name: names[g].sachet, film_id: ids.film[g], film_name: names[g].film, film_g: norms.film_g[g] })),
    loss_pct: norms.loss_pct,
  };
}

const linesOf = (v: unknown): SachetLineIn[] => (Array.isArray(v) ? v : []).slice(0, SACHET_SIZES.length * 2).map((x) => {
  const o = (x ?? {}) as Record<string, unknown>;
  return { size_g: Number(o.size_g), nos: num(o.nos), film_kg: num(o.film_kg) };
});

async function prepare(unit: string, body: Record<string, unknown>) {
  const issued = num(body.milk_l);
  const lines = linesOf(body.lines);
  const result = sachetCalc(issued, lines, normsOf(await getNorms(unit)));
  return { issued, lines, result };
}

export async function previewSachets(unit: string, body: Record<string, unknown>) { return (await prepare(unit, body)).result; }

export async function listSachetRuns(unit: string) {
  const { data, error } = await supabase.from('mfg_process_charts').select('id, chart_no, entry_date, status, input, result, remarks').eq('dairy_unit_id', unit).is('template_id', null)
    .order('entry_date', { ascending: false }).order('id', { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: Row) => {
    const res = (r.result ?? {}) as Row;
    return {
      id: Number(r.id), no: String(r.chart_no), entry_date: String(r.entry_date), status: String(r.status), remarks: (r.remarks as string | null) ?? null,
      total_nos: num(res.total_nos), total_kg: num(res.total_kg), issued_l: num(res.issued_l), back_l: num(res.back_l), diff_l: num(res.diff_l), yield_pct: res.yield_pct == null ? null : num(res.yield_pct),
      film_kg: num(res.film_kg), film_loss_pct: res.film_loss_pct == null ? null : num(res.film_loss_pct),
    };
  });
}

export async function getSachetRun(unit: string, id: number) {
  const { data: c, error } = await supabase.from('mfg_process_charts').select('*').eq('dairy_unit_id', unit).eq('id', id).is('template_id', null).maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) throw new MfgError('Entry not found', 404);
  return { id: Number(c.id), no: String(c.chart_no), entry_date: String(c.entry_date), status: String(c.status), milk_id: Number(c.product_id), milk_l: num((c.input as Row | null)?.milk_l), lines: c.lines, result: c.result, remarks: c.remarks ?? '' };
}

export async function saveSachetRun(unit: string, userId: string, userName: string, id: number | null, body: Record<string, unknown>) {
  if (!DATE_RE.test(String(body.entry_date ?? ''))) throw new MfgError('Choose the date.');
  const { ids } = await ensureProducts(unit, userId, userName, body.milk_id);
  const p = await prepare(unit, body);
  if (p.result.errors.length > 0) throw new MfgError(p.result.errors[0]);
  const row = {
    dairy_unit_id: unit, entry_date: body.entry_date, product_id: ids.milk, template_id: null, input: { kind: 'sachet', milk_l: p.issued }, lines: p.result.lines.map((l) => ({ size_g: l.size_g, nos: l.nos, film_kg: l.film_kg })), result: p.result,
    remarks: String(body.remarks ?? '').trim().slice(0, 300) || null,
  };
  if (id) {
    const { data: cur } = await supabase.from('mfg_process_charts').select('status').eq('dairy_unit_id', unit).eq('id', id).is('template_id', null).maybeSingle();
    if (!cur) throw new MfgError('Entry not found', 404);
    if (cur.status !== 'open') throw new MfgError('A confirmed entry cannot be changed.');
    const { error } = await supabase.from('mfg_process_charts').update(row).eq('id', id).eq('dairy_unit_id', unit);
    if (error) throw new Error(error.message);
    await audit(unit, 'process', id, 'edit', 'open', 'open', userId, userName);
    return { id, result: p.result };
  }
  const { data, error } = await supabase.from('mfg_process_charts').insert({ ...row, created_by: Number(userId) }).select('id').single();
  if (error) throw new Error(error.message);
  await audit(unit, 'process', data.id, 'create', null, 'open', userId, userName);
  return { id: Number(data.id), result: p.result };
}

export async function confirmSachetRun(unit: string, userId: string, userName: string, id: number) {
  const { data: c, error } = await supabase.from('mfg_process_charts').select('*').eq('dairy_unit_id', unit).eq('id', id).is('template_id', null).maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) throw new MfgError('Entry not found', 404);
  if (c.status === 'confirmed') return { id, already: true };
  await assertDayOpen(unit, String(c.entry_date));
  const { ids } = await ensureProducts(unit, userId, userName, c.product_id);
  const p = await prepare(unit, { milk_l: (c.input as Row | null)?.milk_l, lines: c.lines });
  if (p.result.errors.length > 0) throw new MfgError(p.result.errors[0]);
  const bal = (await stockBalances(unit)).find((b) => b.product_id === ids.milk);
  let rows;
  try { rows = sachetRows(String(c.chart_no), ids, p.result, { qty_kg: bal?.qty_kg ?? 0, qty_l: bal?.qty_l ?? 0, qty_nos: bal?.qty_nos ?? 0, kg_fat: bal?.kg_fat ?? 0, kg_snf: bal?.kg_snf ?? 0 }); } catch (e) { throw new MfgError((e as Error).message); }
  const { error: pe } = await supabase.rpc('mfg_post_doc', { p: { dairy_unit_id: Number(unit), doc_type: 'process', doc_id: id, user_id: Number(userId), user_name: userName, date: String(c.entry_date), ledger: rows } });
  if (pe) throw await postingError(unit, pe, rows);
  return { id };
}

/** A draft that was never added to stock can be deleted; a confirmed entry has moved stock and stays. */
export async function deleteSachetRun(unit: string, userId: string, userName: string, id: number) {
  const { data: c, error } = await supabase.from('mfg_process_charts').select('status').eq('dairy_unit_id', unit).eq('id', id).is('template_id', null).maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) throw new MfgError('Entry not found', 404);
  if (c.status !== 'open') throw new MfgError('An entry that was added to stock cannot be deleted.');
  const { error: de } = await supabase.from('mfg_process_charts').delete().eq('id', id).eq('dairy_unit_id', unit).eq('status', 'open');
  if (de) throw new Error(de.message);
  await audit(unit, 'process', id, 'delete', 'open', null, userId, userName);
  return { id };
}
