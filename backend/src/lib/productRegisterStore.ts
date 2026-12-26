import { PRODUCT_SECTIONS } from './stockSections';
import { supabase } from '../supabase';
import { MfgError } from './mfgStore';
import { trackedProducts } from './mfgCloseStore';
import { syncWholeMilkStock } from './mfgAckStock';
import { DATE_RE, MAX_RANGE_DAYS, addDays, todayIst } from './common';
import { periodStatement, productRegister, type RegisterRaw } from './productRegister';

/** The period asked for, never past today (a future date has no stock yet). */
function period(from: string, to: string) {
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) throw new MfgError('Choose the from and to dates.');
  if (from > to) throw new MfgError('The from date is after the to date.');
  if (to > addDays(from, MAX_RANGE_DAYS - 1)) throw new MfgError('Choose a period of one year or less.');
  const today = todayIst();
  if (from > today) throw new MfgError('The from date is in the future.');
  return { from, to: to > today ? today : to };
}

async function ledger(unit: string, to: string, productId?: number): Promise<RegisterRaw[]> {
  const out: RegisterRaw[] = [];
  for (let at = 0; ; at += 1000) {
    let q = supabase.from('mfg_stock_ledger').select('product_id, entry_date, movement_type, doc_id, qty_kg, qty_l, qty_nos, kg_fat, kg_snf, note')
      .eq('dairy_unit_id', unit).lte('entry_date', to);
    if (productId) q = q.eq('product_id', productId);
    const { data, error } = await q.order('id').range(at, at + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as RegisterRaw[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** Batch id -> the name of the product the batch made, for the issues in the period. */
async function batchProducts(unit: string, rows: RegisterRaw[], from: string): Promise<Map<number, string>> {
  const ids = [...new Set(rows.filter((r) => r.movement_type === 'ISSUE_TO_PRODUCTION' && r.entry_date >= from).map((r) => Number(r.doc_id)))];
  const made = new Map<number, string>();
  if (!ids.length) return made;
  const { data: products, error: pe } = await supabase.from('production_products').select('id, name').eq('dairy_unit_id', unit);
  if (pe) throw new Error(pe.message);
  const names = new Map((products ?? []).map((p) => [Number(p.id), String(p.name)]));
  for (let at = 0; at < ids.length; at += 200) {
    const { data, error } = await supabase.from('production_batches').select('id, product_id').eq('dairy_unit_id', unit).in('id', ids.slice(at, at + 200));
    if (error) throw new Error(error.message);
    for (const b of data ?? []) made.set(Number(b.id), names.get(Number(b.product_id)) ?? '');
  }
  return made;
}

export async function getRegister(unit: string, productId: number, fromRaw: string, toRaw: string, section = '') {
  const { from, to } = period(fromRaw, toRaw);
  await syncWholeMilkStock(unit);
  const inSection = Object.prototype.hasOwnProperty.call(PRODUCT_SECTIONS, section) ? PRODUCT_SECTIONS[section] : undefined;
  const products = (await trackedProducts(unit)).filter((p) => !inSection || inSection(p));
  const product = productId ? products.find((p) => p.id === productId) : products.find((p) => p.code === 'WHOLE_MILK') ?? products[0];
  if (!product) throw new MfgError(inSection ? 'No product of this kind yet. Add it on the Products screen (and choose its kind).' : 'Choose a product that is tracked in stock.');
  const rows = await ledger(unit, to, product.id);
  const made = await batchProducts(unit, rows, from);
  return { from, to, product, products, ...productRegister(rows, product.unit, from, to, made) };
}

export async function getStatement(unit: string, fromRaw: string, toRaw: string) {
  const { from, to } = period(fromRaw, toRaw);
  await syncWholeMilkStock(unit);
  const [products, rows] = await Promise.all([trackedProducts(unit), ledger(unit, to)]);
  const made = await batchProducts(unit, rows, from);
  return { from, to, rows: periodStatement(products, rows, from, to, made) };
}
