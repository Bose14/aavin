import { supabase } from '../supabase';
import { MfgError, assertDayOpen, audit } from './mfgStore';
import { addStockEntry, stockBalances } from './mfgBatchStore';
import { STOCK_ENTRY_TYPES } from './stockEntryTypes';
import { trackedProducts } from './mfgCloseStore';
import { syncWholeMilkStock } from './mfgAckStock';
import { DATE_RE, MAX_RANGE_DAYS, addDays, todayIst } from './common';
import { consumables } from './consumables';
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

/** Not kept in any ledger: water, and the "Marketing" lines that only label a statement. */
const NOT_STOCKED = /^WATER$|_MKG$/;

export interface LedgerProduct { id: number; code: string; name: string; unit: string; kind: string | null }

/** Every product that can have a ledger, including those only named on statements so far (butter, butter milk...). */
export async function ledgerProducts(unit: string): Promise<LedgerProduct[]> {
  const { data, error } = await supabase.from('production_products').select('id, code, name, unit, kind').eq('dairy_unit_id', unit).eq('is_active', true).order('sort_order');
  if (error) throw new Error(error.message);
  return (data ?? []).filter((p) => !NOT_STOCKED.test(String(p.code)))
    .map((p) => ({ id: Number(p.id), code: String(p.code), name: String(p.name), unit: String(p.unit), kind: (p.kind ?? null) as string | null }));
}

/** A product so far only named on statements starts being kept in stock with its first entry. */
export async function keepInStock<T>(unit: string, product: LedgerProduct, post: () => Promise<T>): Promise<T> {
  if (product.kind) return post();
  const setKind = async (kind: string | null) => {
    const { error } = await supabase.from('production_products').update({ kind }).eq('dairy_unit_id', unit).eq('id', product.id);
    if (error) throw new Error(error.message);
  };
  await setKind('ingredient');
  try {
    return await post();
  } catch (err) {
    await setKind(null); // nothing was posted: leave the product as it was
    throw err;
  }
}

/** One product's register. `everyProduct` lists all active products, not only those already kept in stock. */
export async function getRegister(unit: string, productId: number, fromRaw: string, toRaw: string, everyProduct = false) {
  const { from, to } = period(fromRaw, toRaw);
  await syncWholeMilkStock(unit);
  const products = everyProduct ? await ledgerProducts(unit) : await trackedProducts(unit);
  const product = productId ? products.find((p) => p.id === productId) : products.find((p) => p.code === 'WHOLE_MILK') ?? products[0];
  if (!product) throw new MfgError('Choose a product.');
  const rows = await ledger(unit, to, product.id);
  const made = await batchProducts(unit, rows, from);
  const entries = everyProduct ? await typedEntries(unit, product.id, from, to) : [];
  return { from, to, product, products, entries, ...productRegister(rows, product.unit, from, to, made) };
}

// ---- entries typed on the Product Ledgers page ---------------------------------------------------------------------

const ENTRY = 'product_ledger';
const CANCEL = 'product_ledger_cancel';

async function typedEntries(unit: string, productId: number, from: string, to: string) {
  const { data, error } = await supabase.from('mfg_stock_ledger').select('id, entry_date, movement_type, doc_type, doc_id, qty_kg, qty_l, qty_nos, note')
    .eq('dairy_unit_id', unit).eq('product_id', productId).in('doc_type', [ENTRY, CANCEL]).gte('entry_date', from).lte('entry_date', to).order('id');
  if (error) throw new Error(error.message);
  const cancelled = new Set((data ?? []).filter((r) => r.doc_type === CANCEL).map((r) => Number(r.doc_id)));
  return (data ?? []).filter((r) => r.doc_type === ENTRY).map((r) => ({
    id: Number(r.id), date: String(r.entry_date), type: String(r.movement_type), qty_kg: Number(r.qty_kg), qty_l: r.qty_l == null ? null : Number(r.qty_l),
    qty_nos: Number(r.qty_nos ?? 0), note: String(r.note ?? ''), cancelled: cancelled.has(Number(r.id)),
  }));
}

export async function addLedgerEntry(unit: string, userId: string, userName: string, body: Record<string, unknown>) {
  const type = String(body.movement_type ?? '');
  if (!['OPENING', 'RECEIPT', 'PHYSICAL_ADJUSTMENT'].includes(type) && !STOCK_ENTRY_TYPES[type]) throw new MfgError('Choose the type of entry.');
  if (String(body.entry_date ?? '') > todayIst()) throw new MfgError('The date is in the future.');
  const product = (await ledgerProducts(unit)).find((p) => p.id === Number(body.product_id));
  if (!product) throw new MfgError('Choose the product.');
  const note = [String(body.party ?? '').trim(), String(body.remarks ?? '').trim()].filter(Boolean).join(' - ');
  return keepInStock(unit, product, () => addStockEntry(unit, userId, userName, { ...body, note }, ENTRY));
}

/** A wrong entry is reversed by a second row on the same date; both stay in the ledger. */
export async function cancelLedgerEntry(unit: string, userId: string, userName: string, id: number) {
  const { data: r, error } = await supabase.from('mfg_stock_ledger').select('entry_date, product_id, movement_type, qty_kg, kg_fat, kg_snf, qty_l, qty_nos, note')
    .eq('dairy_unit_id', unit).eq('id', id).eq('doc_type', ENTRY).maybeSingle();
  if (error) throw new Error(error.message);
  if (!r) throw new MfgError('Entry not found', 404);
  const { data: done, error: de } = await supabase.from('mfg_stock_ledger').select('id').eq('dairy_unit_id', unit).eq('doc_type', CANCEL).eq('doc_id', id).limit(1);
  if (de) throw new Error(de.message);
  if (done?.length) throw new MfgError('This entry is already cancelled.');
  await assertDayOpen(unit, String(r.entry_date));
  const have = (await stockBalances(unit)).find((b) => b.product_id === Number(r.product_id));
  // taking back an entry that added stock is refused once that stock has been used
  if ((Number(r.qty_kg) > 0 && Number(have?.qty_kg ?? 0) - Number(r.qty_kg) < -0.001) || (Number(r.qty_nos ?? 0) > 0 && Number(have?.qty_nos ?? 0) - Number(r.qty_nos) < -0.001)) {
    throw new MfgError('It cannot be cancelled: the stock has already been used.');
  }
  const neg = (v: unknown) => (v == null ? null : -Number(v));
  const { error: ie } = await supabase.from('mfg_stock_ledger').insert({
    dairy_unit_id: unit, entry_date: r.entry_date, product_id: r.product_id, qty_kg: -Number(r.qty_kg), kg_fat: -Number(r.kg_fat), kg_snf: -Number(r.kg_snf), qty_l: neg(r.qty_l), qty_nos: -Number(r.qty_nos ?? 0),
    movement_type: r.movement_type, doc_type: CANCEL, doc_id: id, note: r.note, created_by: Number(userId),
  });
  if (ie) throw new Error(ie.message);
  await audit(unit, 'stock', id, 'cancelled', null, 'cancelled', userId, userName);
  return { ok: true };
}

export async function getConsumables(unit: string, fromRaw: string, toRaw: string) {
  const { from, to } = period(fromRaw, toRaw);
  const [products, rows] = await Promise.all([ledgerProducts(unit), ledger(unit, to)]);
  return { from, to, ...consumables(products, rows, from, to) };
}

export async function getStatement(unit: string, fromRaw: string, toRaw: string) {
  const { from, to } = period(fromRaw, toRaw);
  await syncWholeMilkStock(unit);
  const [products, rows] = await Promise.all([trackedProducts(unit), ledger(unit, to)]);
  const made = await batchProducts(unit, rows, from);
  return { from, to, rows: periodStatement(products, rows, from, to, made) };
}
