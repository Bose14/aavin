import { supabase } from '../supabase';
import { MfgError, assertDayOpen, audit } from './mfgStore';
import { trackedProducts } from './mfgCloseStore';
import { addStockEntry, stockBalances } from './mfgBatchStore';
import { listTransfers } from './transferStore';
import { listDirect } from './directStore';
import { fetchAllPages } from './paging';
import { DATE_RE, milkModeLabel, todayIst } from './common';
import { stockSections, type Move, type Sent } from './stockSections';

export async function getStockSections(unit: string, from: string, to: string) {
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) throw new MfgError('Choose the from and to dates.');
  const [products, moves, transfers, direct] = await Promise.all([
    trackedProducts(unit),
    fetchAllPages<Move>((a, b) => supabase.from('mfg_stock_ledger').select('id, entry_date, product_id, movement_type, doc_type, doc_id, qty_kg, qty_l, qty_nos, kg_fat, kg_snf, note')
      .eq('dairy_unit_id', unit).gte('entry_date', from).lte('entry_date', to).order('id').range(a, b) as never),
    listTransfers(unit, { from, to }),
    listDirect(unit, from, to),
  ]);
  if (moves.error) throw new Error(moves.error.message);
  // a receipt of the period may have been cancelled by a row dated outside it: the cancel is posted on the same date, so it is here
  const sent: Sent[] = [
    ...transfers.map((t) => {
      const r = t as typeof t & { transfer_date: string; vehicle_number?: string; dc_number?: string; milk_mode?: string; status?: string };
      return {
        date: r.transfer_date, destination: t.destination_name, product: t.product_name, vehicle: String(r.vehicle_number ?? ''), dc_number: String(r.dc_number ?? ''),
        litres: t.sent_qty, fat_pct: t.sent_fat_pct ?? 0, snf_pct: t.sent_snf_pct ?? 0, mode: milkModeLabel(r.milk_mode), status: String(r.status ?? ''), from: 'Dairy' as const,
      };
    }),
    ...direct.map((t) => ({
      date: t.trip_date, destination: t.destination, product: 'Milk', vehicle: t.vehicle_number, dc_number: t.dc_numbers,
      litres: t.sent_qty, fat_pct: t.sent_fat_pct ?? 0, snf_pct: t.sent_snf_pct ?? 0, mode: t.mode_of_milk, status: t.status, from: 'BMC' as const,
    })),
  ];
  return { from, to, ...stockSections(moves.data ?? [], sent, products), products: await receivable(unit) };
}

/** Not received back from conversion: water, and the "Marketing" lines that only label a statement. */
const NOT_RECEIVED = /^WATER$|_MKG$/;

/** Every product a conversion can give back, including those only named on statements so far (butter, butter milk...). */
async function receivable(unit: string) {
  const { data, error } = await supabase.from('production_products').select('id, code, name, unit, kind').eq('dairy_unit_id', unit).eq('is_active', true).order('sort_order');
  if (error) throw new Error(error.message);
  return (data ?? []).filter((p) => p.kind !== 'consumable' && !NOT_RECEIVED.test(String(p.code)))
    .map((p) => ({ id: Number(p.id), name: String(p.name), unit: String(p.unit), kind: (p.kind ?? null) as string | null }));
}

/** SMP, butter or any product received back for milk or cream sent for conversion: an ordinary stock receipt, marked as such. */
export async function addConversionReceipt(unit: string, userId: string, userName: string, body: Record<string, unknown>) {
  const from = String(body.from_party ?? '').trim();
  if (!from) throw new MfgError('Enter who it was received from.');
  if (String(body.entry_date ?? '') > todayIst()) throw new MfgError('The date is in the future.');
  const note = [from, String(body.remarks ?? '').trim()].filter(Boolean).join(' - ');
  const product = (await receivable(unit)).find((p) => p.id === Number(body.product_id));
  if (!product) throw new MfgError('Choose the product.');
  // a product so far only named on statements starts being kept in stock with its first receipt
  const setKind = async (kind: string | null) => {
    const { error } = await supabase.from('production_products').update({ kind }).eq('dairy_unit_id', unit).eq('id', product.id);
    if (error) throw new Error(error.message);
  };
  if (!product.kind) await setKind('ingredient');
  try {
    return await addStockEntry(unit, userId, userName, { ...body, movement_type: 'RECEIPT', note }, 'conversion_receipt');
  } catch (err) {
    if (!product.kind) await setKind(null); // nothing was posted: leave the product as it was
    throw err;
  }
}

/** A wrong receipt is reversed by a second row on the same date; both stay in the ledger. */
export async function cancelConversionReceipt(unit: string, userId: string, userName: string, id: number) {
  const { data: r, error } = await supabase.from('mfg_stock_ledger').select('entry_date, product_id, qty_kg, kg_fat, kg_snf, qty_l, qty_nos, note')
    .eq('dairy_unit_id', unit).eq('id', id).eq('doc_type', 'conversion_receipt').maybeSingle();
  if (error) throw new Error(error.message);
  if (!r) throw new MfgError('Entry not found', 404);
  const { data: done, error: de } = await supabase.from('mfg_stock_ledger').select('id').eq('dairy_unit_id', unit).eq('doc_type', 'conversion_receipt_cancel').eq('doc_id', id).limit(1);
  if (de) throw new Error(de.message);
  if (done?.length) throw new MfgError('This receipt is already cancelled.');
  await assertDayOpen(unit, String(r.entry_date));
  const have = (await stockBalances(unit)).find((b) => b.product_id === Number(r.product_id));
  if (Number(have?.qty_kg ?? 0) - Number(r.qty_kg) < -0.001 || Number(have?.qty_nos ?? 0) - Number(r.qty_nos ?? 0) < -0.001) {
    throw new MfgError('It cannot be cancelled: the stock has already been used.');
  }
  const neg = (v: unknown) => (v == null ? null : -Number(v));
  const { error: ie } = await supabase.from('mfg_stock_ledger').insert({
    dairy_unit_id: unit, entry_date: r.entry_date, product_id: r.product_id, qty_kg: -Number(r.qty_kg), kg_fat: -Number(r.kg_fat), kg_snf: -Number(r.kg_snf), qty_l: neg(r.qty_l), qty_nos: -Number(r.qty_nos ?? 0),
    movement_type: 'RECEIPT', doc_type: 'conversion_receipt_cancel', doc_id: id, note: r.note, created_by: Number(userId),
  });
  if (ie) throw new Error(ie.message);
  await audit(unit, 'stock', id, 'cancelled', null, 'cancelled', userId, userName);
  return { ok: true };
}
