/**
 * Products of one production dairy unit: add, rename, switch on/off, and the preparation template of a milk product.
 * The product list is common to every dairy unit: a product added by one unit is ON for that unit and listed but OFF
 * for all the others, which can turn it on for themselves. Each unit keeps its own row (its own stock, templates and
 * requests), and every query is filtered by the caller's own dairy unit (taken from the login, never from the request).
 * A product that was never used can be deleted (deleteProduct); a used one is switched off, never removed.
 */
import { supabase } from '../supabase';
import { audit, MfgError } from './mfgStore';
import { num } from './common';
import type { Row } from './json';

export const PRODUCT_KINDS = ['ingredient', 'milk_variant', 'finished', 'consumable'] as const;
export const PRODUCT_UNITS = ['L', 'Kg', 'Nos'] as const;
type Kind = (typeof PRODUCT_KINDS)[number];
type Unit = (typeof PRODUCT_UNITS)[number];

export interface ProductRow {
  id: number; code: string; name: string; unit: string; kind: string | null; is_active: boolean; sort_order: number;
  has_template: boolean; in_use: boolean;
}

/** A code made from the name: capitals, digits and underscores (Cup Curd Plus -> CUP_CURD_PLUS). */
export function codeFromName(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30);
}

/** What a kind may be counted in: consumables are weighed or counted, never in litres; pouches and the like are counted. */
export function assertKindUnit(kind: Kind, unit: Unit): void {
  if (kind === 'consumable' && unit === 'L') throw new MfgError('A consumable is counted in Nos or weighed in Kg, not in litres.');
  if (kind === 'finished' && unit === 'Kg') throw new MfgError('A packed (finished) product is counted in Nos or measured in litres.');
  if (kind === 'milk_variant' && unit === 'Nos') throw new MfgError('A milk product is measured in litres or Kg, not counted in Nos.');
}

/** The name of another product of this unit equal to `name`, ignoring capitals (null when free). */
async function nameTaken(unit: string, name: string, exceptId?: number): Promise<string | null> {
  const escaped = name.replace(/[\\%_]/g, (c) => `\\${c}`);
  let q = supabase.from('production_products').select('id, name').eq('dairy_unit_id', unit).ilike('name', escaped);
  if (exceptId != null) q = q.neq('id', exceptId);
  const { data, error } = await q.limit(1);
  if (error) throw new Error(error.message);
  return data && data.length > 0 ? String(data[0].name) : null;
}

interface CatalogSpec { code: string; name: string; unit: string; kind: string }

/** Gives `unit` an OFF row for every common product it does not have yet (matched by code). Safe to repeat. */
export async function syncCatalog(unit: string): Promise<void> {
  const [{ data: mine, error: me }, { data: others, error: oe }] = await Promise.all([
    supabase.from('production_products').select('code, sort_order').eq('dairy_unit_id', unit),
    supabase.from('production_products').select('code, name, unit, kind, sort_order').neq('dairy_unit_id', unit).not('kind', 'is', null).order('sort_order'),
  ]);
  if (me) throw new Error(me.message);
  if (oe) throw new Error(oe.message);
  const have = new Set((mine ?? []).map((p) => String(p.code)));
  const missing = new Map<string, CatalogSpec>();
  for (const o of others ?? []) if (!have.has(String(o.code)) && !missing.has(String(o.code))) missing.set(String(o.code), { code: String(o.code), name: String(o.name), unit: String(o.unit), kind: String(o.kind) });
  if (missing.size === 0) return;
  let sort = Math.max(0, ...(mine ?? []).map((p) => Number(p.sort_order))) ;
  const rows = [...missing.values()].map((m) => ({ dairy_unit_id: unit, ...m, sort_order: ++sort, is_active: false }));
  const { error } = await supabase.from('production_products').upsert(rows, { onConflict: 'dairy_unit_id,code', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

/** A newly added product is listed, switched OFF, for every other dairy unit that does not have its code. */
async function offerToOtherUnits(unit: string, spec: CatalogSpec): Promise<void> {
  const [{ data: units, error: ue }, { data: have, error: he }] = await Promise.all([
    supabase.from('dairy_units').select('id'),
    supabase.from('production_products').select('dairy_unit_id').eq('code', spec.code),
  ]);
  if (ue) throw new Error(ue.message);
  if (he) throw new Error(he.message);
  const has = new Set((have ?? []).map((r) => String(r.dairy_unit_id)));
  const rows = (units ?? []).filter((u) => String(u.id) !== unit && !has.has(String(u.id))).map((u) => ({ dairy_unit_id: u.id, ...spec, sort_order: 900, is_active: false }));
  if (rows.length === 0) return;
  const { error } = await supabase.from('production_products').upsert(rows, { onConflict: 'dairy_unit_id,code', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

export async function listProducts(unit: string): Promise<ProductRow[]> {
  await syncCatalog(unit);
  const [{ data: prods, error }, { data: tpls, error: te }, { data: used, error: ue }] = await Promise.all([
    supabase.from('production_products').select('id, code, name, unit, kind, is_active, sort_order').eq('dairy_unit_id', unit).order('sort_order').order('id'),
    supabase.from('product_templates').select('product_id').eq('dairy_unit_id', unit).eq('is_active', true),
    supabase.from('mfg_stock_ledger').select('product_id').eq('dairy_unit_id', unit),
  ]);
  if (error) throw new Error(error.message);
  if (te) throw new Error(te.message);
  if (ue) throw new Error(ue.message);
  const hasTpl = new Set((tpls ?? []).map((t) => Number(t.product_id)));
  const inUse = new Set((used ?? []).map((t) => Number(t.product_id)));
  return (prods ?? []).map((p) => ({
    id: Number(p.id), code: String(p.code), name: String(p.name), unit: String(p.unit), kind: p.kind ?? null, is_active: !!p.is_active, sort_order: Number(p.sort_order),
    has_template: hasTpl.has(Number(p.id)), in_use: inUse.has(Number(p.id)),
  }));
}

async function ownProduct(unit: string, id: number) {
  const { data, error } = await supabase.from('production_products').select('id, code, name, unit, kind, is_active').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new MfgError('Product not found', 404);
  return data;
}

export async function createProduct(unit: string, userId: string, userName: string, body: Record<string, unknown>) {
  const name = String(body.name ?? '').trim();
  if (name.length < 2 || name.length > 80) throw new MfgError('Enter the product name (2 to 80 characters).');
  const kind = String(body.kind ?? '') as Kind;
  if (!PRODUCT_KINDS.includes(kind)) throw new MfgError('Choose what kind of product this is.');
  const pUnit = String(body.unit ?? '') as Unit;
  if (!PRODUCT_UNITS.includes(pUnit)) throw new MfgError('Choose the unit: Lit, Kg or Nos.');
  assertKindUnit(kind, pUnit);
  const code = (String(body.code ?? '').trim() ? codeFromName(String(body.code)) : codeFromName(name));
  if (!code) throw new MfgError('Enter a code made of letters or digits.');
  const taken = await nameTaken(unit, name);
  if (taken) throw new MfgError(`This unit already has a product "${taken}" with this name. If it is switched off, turn it on in the list.`);
  const { data: sameCode, error: se } = await supabase.from('production_products').select('name').eq('dairy_unit_id', unit).eq('code', code).limit(1);
  if (se) throw new Error(se.message);
  if (sameCode && sameCode.length > 0) throw new MfgError(`This unit already has a product "${sameCode[0].name}" with the code ${code}.`);
  const { data: last } = await supabase.from('production_products').select('sort_order').eq('dairy_unit_id', unit).order('sort_order', { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await supabase.from('production_products').insert({
    dairy_unit_id: unit, code, name, unit: pUnit, kind, sort_order: Number(last?.sort_order ?? 0) + 1, is_active: true,
  }).select('id').single();
  if (error) throw new Error(error.message);
  await offerToOtherUnits(unit, { code, name, unit: pUnit, kind });
  await audit(unit, 'product', data.id, 'create', null, null, userId, userName, { name, code, kind, unit: pUnit });
  return { id: Number(data.id), code };
}

/** Rename or switch a product on/off. Kind and unit change only while nothing has been posted for it. */
/**
 * When a unit turns on a milk product it has no recipe for, it starts from the recipe another unit already uses for the
 * same product code (ingredients matched by code). The unit can change it afterwards. Returns true when one was copied.
 */
async function copyTemplateFromOtherUnit(unit: string, userId: string, userName: string, prod: Row): Promise<boolean> {
  if (prod.kind !== 'milk_variant') return false;
  const { data: mine } = await supabase.from('product_templates').select('id').eq('dairy_unit_id', unit).eq('product_id', prod.id).maybeSingle();
  if (mine) return false;
  const { data: same, error } = await supabase.from('production_products').select('id, dairy_unit_id, code').eq('code', prod.code).neq('dairy_unit_id', unit);
  if (error) throw new Error(error.message);
  for (const o of same ?? []) {
    const src = await getProductTemplate(String(o.dairy_unit_id), Number(o.id));
    if (!src || !src.is_active) continue;
    const { data: srcProds } = await supabase.from('production_products').select('id, code').eq('dairy_unit_id', String(o.dairy_unit_id)).in('id', src.ingredients.map((i) => i.product_id));
    const codeOf = new Map((srcProds ?? []).map((p) => [Number(p.id), String(p.code)]));
    const { data: myProds } = await supabase.from('production_products').select('id, code').eq('dairy_unit_id', unit);
    const idOf = new Map((myProds ?? []).map((p) => [String(p.code), Number(p.id)]));
    const ings = src.ingredients.map((i) => ({ ...i, product_id: idOf.get(codeOf.get(i.product_id) ?? '') ?? 0 }));
    if (ings.some((i) => !i.product_id)) continue;
    await saveProductTemplate(unit, userId, userName, Number(prod.id), { ...src, ingredients: ings } as unknown as TemplateBody);
    return true;
  }
  return false;
}

export async function updateProduct(unit: string, userId: string, userName: string, id: number, body: Record<string, unknown>) {
  const cur = { ...(await ownProduct(unit, id)) };
  const patch: Record<string, unknown> = {};
  if (body.name != null) {
    const name = String(body.name).trim();
    if (name.length < 2 || name.length > 80) throw new MfgError('Enter the product name (2 to 80 characters).');
    if (await nameTaken(unit, name, id)) throw new MfgError('This unit already has a product with this name.');
    patch.name = name;
  }
  if (body.kind != null || body.unit != null) {
    const kind = String(body.kind ?? cur.kind ?? '') as Kind;
    const pUnit = String(body.unit ?? cur.unit) as Unit;
    if (!PRODUCT_KINDS.includes(kind) || !PRODUCT_UNITS.includes(pUnit)) throw new MfgError('Choose a valid kind and unit.');
    if (kind !== cur.kind || pUnit !== cur.unit) {
      assertKindUnit(kind, pUnit);
      const { count, error } = await supabase.from('mfg_stock_ledger').select('id', { count: 'exact', head: true }).eq('dairy_unit_id', unit).eq('product_id', id);
      if (error) throw new Error(error.message);
      if ((count ?? 0) > 0) throw new MfgError('Stock has already been posted for this product, so its kind and unit cannot change. Add a new product instead.');
      patch.kind = kind; patch.unit = pUnit;
    }
  }
  if (body.is_active != null) patch.is_active = !!body.is_active;
  if (Object.keys(patch).length === 0) return { id };
  const { error } = await supabase.from('production_products').update(patch).eq('dairy_unit_id', unit).eq('id', id);
  if (error) throw new Error(error.message);
  // a switched-off product also stops being offered for new requests
  if (patch.is_active != null) await supabase.from('product_templates').update({ is_active: !!patch.is_active }).eq('dairy_unit_id', unit).eq('product_id', id);
  await audit(unit, 'product', id, 'update', null, null, userId, userName, patch);
  const copied = patch.is_active === true && !cur.is_active ? await copyTemplateFromOtherUnit(unit, userId, userName, { ...cur, id, ...patch }) : false;
  return { id, template_copied: copied };
}

/** Tables that hold a product id, as [table, column]. A product with a row in any of them has been used and is not deleted. */
const PRODUCT_USES: Array<[string, string]> = [
  ['mfg_stock_ledger', 'product_id'], ['production_stock_lines', 'product_id'], ['dairy_transfers', 'product_id'], ['production_requests', 'product_id'],
  ['prep_charts', 'product_id'], ['prep_chart_lines', 'product_id'], ['production_batches', 'product_id'], ['production_batch_lines', 'product_id'],
  ['lab_tests', 'product_id'], ['mfg_day_close_lines', 'product_id'], ['mfg_vehicle_trip_items', 'product_id'], ['mfg_party_entries', 'product_id'],
  ['mfg_process_types', 'product_id'], ['mfg_pack_templates', 'milk_product_id'], ['mfg_pack_templates', 'pack_product_id'], ['mfg_pack_templates', 'film_product_id'],
  ['mfg_pack_templates', 'crate_product_id'], ['product_template_ingredients', 'product_id'], ['product_templates', 'balancing_product_id'],
];

/**
 * Deletes a product that was never used. The list is common to all units (each unit has its own row per code), so the
 * rows of the same code in the other units go with it, and only when they are all unused and switched off there.
 * Anything with stock, charts, batches, packing, trips, ledger entries or an opening quantity is refused: switch it off instead.
 */
export async function deleteProduct(unit: string, userId: string, userName: string, id: number) {
  const cur = await ownProduct(unit, id);
  const { data: copies, error: ce } = await supabase.from('production_products').select('id, dairy_unit_id, is_active').eq('code', cur.code);
  if (ce) throw new Error(ce.message);
  const ids = (copies ?? []).map((c) => Number(c.id));
  if ((copies ?? []).some((c) => String(c.dairy_unit_id) !== unit && c.is_active)) throw new MfgError('Another dairy unit has this product switched on, so it cannot be deleted. Switch it off here instead.');
  const own = ids.filter((i) => i !== id);
  // a template of the product itself does not count as use; it goes with the product when nothing else holds it
  const usedBy = async (table: string, col: string) => {
    const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true }).in(col, ids);
    if (error) throw new Error(error.message);
    return (count ?? 0) > 0;
  };
  for (const [table, col] of PRODUCT_USES) {
    if (await usedBy(table, col)) throw new MfgError('This product has been used (stock, charts, batches, packing or templates refer to it), so it cannot be deleted. Switch it off instead.');
  }
  const { data: heads, error: he } = await supabase.from('production_ledger_heads').select('id').in('product_id', ids);
  if (he) throw new Error(he.message);
  if ((heads ?? []).length > 0) {
    const { count, error } = await supabase.from('production_ledger_entries').select('id', { count: 'exact', head: true }).in('head_id', (heads ?? []).map((h) => Number(h.id)));
    if (error) throw new Error(error.message);
    if ((count ?? 0) > 0) throw new MfgError('This product has ledger entries, so it cannot be deleted. Switch it off instead.');
  }
  const { data: opens, error: oe } = await supabase.from('production_ledger_openings').select('qty').in('product_id', ids);
  if (oe) throw new Error(oe.message);
  if ((opens ?? []).some((o) => Number(o.qty) !== 0)) throw new MfgError('This product has an opening quantity, so it cannot be deleted. Switch it off instead.');
  // nothing refers to it: remove its own template and set-up rows, then the product
  const { data: tpls, error: te } = await supabase.from('product_templates').select('id').in('product_id', ids);
  if (te) throw new Error(te.message);
  const tplIds = (tpls ?? []).map((t) => Number(t.id));
  if (tplIds.length > 0) {
    const r1 = await supabase.from('product_template_ingredients').delete().in('template_id', tplIds);
    if (r1.error) throw new Error(r1.error.message);
    const r2 = await supabase.from('product_templates').delete().in('id', tplIds);
    if (r2.error) throw new Error(r2.error.message);
  }
  const r3 = await supabase.from('mfg_capacities').delete().in('product_id', ids);
  if (r3.error) throw new Error(r3.error.message);
  const r4 = await supabase.from('production_products').delete().in('id', ids);
  if (r4.error) throw new MfgError(`The product could not be deleted (${r4.error.message}). Switch it off instead.`);
  await audit(unit, 'product', id, 'delete', null, null, userId, userName, { name: cur.name, code: cur.code, removed_rows: ids.length, other_unit_rows: own.length });
  return { id, deleted: true };
}

export interface TemplateBody {
  batch_sg?: unknown; target_fat_pct?: unknown; target_snf_pct?: unknown; allowance_factor?: unknown;
  ingredients?: Array<{ product_id?: unknown; role?: unknown; qty_uom?: unknown; sg_mode?: unknown; fixed_sg?: unknown; snf_mode?: unknown; default_fat_pct?: unknown; default_snf_pct?: unknown }>;
}

export async function getProductTemplate(unit: string, productId: number) {
  await ownProduct(unit, productId);
  const { data: t, error } = await supabase.from('product_templates').select('id, batch_sg, target_fat_pct, target_snf_pct, allowance_factor, balancing_product_id, is_active').eq('dairy_unit_id', unit).eq('product_id', productId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!t) return null;
  const { data: ings, error: ie } = await supabase.from('product_template_ingredients').select('product_id, role, qty_uom, sg_mode, fixed_sg, snf_mode, default_fat_pct, default_snf_pct, sort_order').eq('template_id', t.id).order('sort_order');
  if (ie) throw new Error(ie.message);
  return {
    id: Number(t.id), batch_sg: num(t.batch_sg), target_fat_pct: num(t.target_fat_pct), target_snf_pct: num(t.target_snf_pct), allowance_factor: num(t.allowance_factor), is_active: !!t.is_active,
    ingredients: (ings ?? []).map((i: Row) => ({
      product_id: Number(i.product_id), role: String(i.role), qty_uom: String(i.qty_uom), sg_mode: String(i.sg_mode), fixed_sg: i.fixed_sg != null ? num(i.fixed_sg) : null,
      snf_mode: String(i.snf_mode), default_fat_pct: i.default_fat_pct != null ? num(i.default_fat_pct) : null, default_snf_pct: i.default_snf_pct != null ? num(i.default_snf_pct) : null,
    })),
  };
}

/** Create or replace the preparation template of a milk product: targets, the balancing (whole milk) line and the other ingredients. */
export async function saveProductTemplate(unit: string, userId: string, userName: string, productId: number, body: TemplateBody) {
  const prod = await ownProduct(unit, productId);
  if (prod.kind !== 'milk_variant') throw new MfgError('Only a milk product has a preparation template.');
  const sg = num(body.batch_sg); const fat = num(body.target_fat_pct); const snf = num(body.target_snf_pct); const allow = num(body.allowance_factor ?? 100.2);
  if (!(sg > 0.9 && sg < 1.2)) throw new MfgError('Enter the batch SG (for example 1.0298).');
  if (!(fat >= 0 && fat <= 100) || !(snf >= 0 && snf <= 100)) throw new MfgError('Target fat and SNF must be between 0 and 100.');
  if (!(allow >= 90 && allow <= 110)) throw new MfgError('The allowance factor is a percentage close to 100 (for example 100.2).');
  const ings = body.ingredients ?? [];
  if (ings.length === 0) throw new MfgError('Add the ingredients of this product.');
  const ids = ings.map((i) => Number(i.product_id));
  if (new Set(ids).size !== ids.length) throw new MfgError('An ingredient is listed twice.');
  if (ids.includes(productId)) throw new MfgError('A product cannot be an ingredient of itself.');
  const balancing = ings.filter((i) => i.role === 'balancing');
  if (balancing.length !== 1) throw new MfgError('Choose exactly one balancing ingredient (the whole milk line that is worked out).');
  const { data: own, error: oe } = await supabase.from('production_products').select('id').eq('dairy_unit_id', unit).in('id', ids);
  if (oe) throw new Error(oe.message);
  if ((own ?? []).length !== ids.length) throw new MfgError('An ingredient does not belong to this dairy unit.');
  for (const i of ings) {
    if (i.qty_uom !== 'L' && i.qty_uom !== 'kg') throw new MfgError('Each ingredient is measured in Lit or KG.');
    if (i.sg_mode === 'fixed' && !(num(i.fixed_sg) > 0)) throw new MfgError('Enter the fixed SG for the ingredient that uses one.');
  }
  const head = { batch_sg: sg, target_fat_pct: fat, target_snf_pct: snf, allowance_factor: allow, balancing_product_id: Number(balancing[0].product_id), is_active: true };
  const { data: cur } = await supabase.from('product_templates').select('id').eq('dairy_unit_id', unit).eq('product_id', productId).maybeSingle();
  let templateId: number;
  if (cur) {
    const { error } = await supabase.from('product_templates').update(head).eq('dairy_unit_id', unit).eq('id', cur.id);
    if (error) throw new Error(error.message);
    templateId = Number(cur.id);
    const { error: de } = await supabase.from('product_template_ingredients').delete().eq('template_id', templateId);
    if (de) throw new Error(de.message);
  } else {
    const { data, error } = await supabase.from('product_templates').insert({ ...head, dairy_unit_id: unit, product_id: productId }).select('id').single();
    if (error) throw new Error(error.message);
    templateId = Number(data.id);
  }
  const rows = ings.map((i, n) => ({
    template_id: templateId, product_id: Number(i.product_id), role: i.role === 'balancing' ? 'balancing' : 'free', qty_uom: i.qty_uom,
    sg_mode: i.sg_mode === 'fixed' ? 'fixed' : 'formula', fixed_sg: i.sg_mode === 'fixed' ? num(i.fixed_sg) : null,
    snf_mode: i.snf_mode === 'cream_formula' ? 'cream_formula' : 'entered',
    default_fat_pct: i.default_fat_pct == null || i.default_fat_pct === '' ? null : num(i.default_fat_pct),
    default_snf_pct: i.default_snf_pct == null || i.default_snf_pct === '' ? null : num(i.default_snf_pct), sort_order: n + 1,
  }));
  const { error: ie } = await supabase.from('product_template_ingredients').insert(rows);
  if (ie) throw new Error(ie.message);
  await audit(unit, 'product', productId, cur ? 'template_edit' : 'template_create', null, null, userId, userName, { ingredients: rows.length });
  return { id: templateId };
}
