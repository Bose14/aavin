import { supabase } from '../supabase';
import { fetchAllPages } from './paging';
import { transferVariance, type ReceiptInput, type TransferInput } from './transfers';
import { listProducts, loadLedger } from './productionData';

const SELECT = '*, production_products(name, code, unit), dairy_destinations(code, name)';

/** A dairy_transfers row with its product and destination joined in. Other columns pass straight through. */
interface TransferDbRow {
  sent_qty: number | string; sent_fat_pct: number | string | null; sent_snf_pct: number | string | null;
  received_qty: number | string | null; received_fat_pct: number | string | null; received_snf_pct: number | string | null;
  received_gross_kg: number | string | null; received_tare_kg: number | string | null;
  production_products: { name?: string; code?: string; unit?: string } | null;
  dairy_destinations: { code?: string; name?: string } | null;
  [column: string]: unknown;
}

function shape(r: TransferDbRow) {
  const { production_products: p, dairy_destinations: d, ...rest } = r;
  const num = (v: unknown) => (v == null ? null : Number(v));
  const row = {
    ...rest,
    sent_qty: Number(r.sent_qty), sent_fat_pct: num(r.sent_fat_pct), sent_snf_pct: num(r.sent_snf_pct),
    received_qty: num(r.received_qty), received_fat_pct: num(r.received_fat_pct), received_snf_pct: num(r.received_snf_pct),
    received_gross_kg: num(r.received_gross_kg), received_tare_kg: num(r.received_tare_kg),
    product_name: p?.name ?? '', product_code: p?.code ?? '', unit: p?.unit ?? '',
    destination_code: d?.code ?? '', destination_name: d?.name ?? '',
  };
  return { ...row, variance: transferVariance(row) };
}

export async function listTransfers(
  dairyUnitId: string,
  f: { from?: string; to?: string; status?: string; productId?: number },
) {
  const { data, error } = await fetchAllPages<TransferDbRow>((a, b) => {
    let q = supabase.from('dairy_transfers').select(SELECT).eq('dairy_unit_id', dairyUnitId);
    if (f.from) q = q.gte('transfer_date', f.from);
    if (f.to) q = q.lte('transfer_date', f.to);
    if (f.status) q = q.eq('status', f.status);
    if (f.productId) q = q.eq('product_id', f.productId);
    return q.order('transfer_date', { ascending: false }).order('id', { ascending: false }).range(a, b);
  });
  if (error) throw new Error(error.message);
  return (data ?? []).map(shape);
}

async function getOne(dairyUnitId: string, id: number) {
  const { data, error } = await supabase.from('dairy_transfers').select(SELECT).eq('dairy_unit_id', dairyUnitId).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? shape(data) : null;
}

export class TransferError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

async function checkRefs(dairyUnitId: string, productId: number, destinationId: number) {
  const [p, d] = await Promise.all([
    supabase.from('production_products').select('id').eq('id', productId).eq('dairy_unit_id', dairyUnitId).maybeSingle(),
    supabase.from('dairy_destinations').select('id').eq('id', destinationId).eq('dairy_unit_id', dairyUnitId).maybeSingle(),
  ]);
  if (!p.data) throw new TransferError('That product is not set up for this dairy unit.');
  if (!d.data) throw new TransferError('That destination is not set up for this dairy unit.');
}

export async function createTransfer(dairyUnitId: string, input: TransferInput) {
  await checkRefs(dairyUnitId, input.product_id, input.destination_id);
  const { data, error } = await supabase.from('dairy_transfers').insert({ ...input, dairy_unit_id: dairyUnitId }).select('id').single();
  if (error) throw new Error(error.message);
  return getOne(dairyUnitId, data.id);
}

export async function updateTransfer(dairyUnitId: string, id: number, input: TransferInput) {
  if (!(await getOne(dairyUnitId, id))) return null;
  await checkRefs(dairyUnitId, input.product_id, input.destination_id);
  const { error } = await supabase.from('dairy_transfers')
    .update({ ...input, updated_at: new Date().toISOString() }).eq('id', id).eq('dairy_unit_id', dairyUnitId);
  if (error) throw new Error(error.message);
  return getOne(dairyUnitId, id);
}

export async function recordReceipt(dairyUnitId: string, id: number, input: ReceiptInput) {
  if (!(await getOne(dairyUnitId, id))) return null;
  const { remarks, ...rest } = input;
  const { error } = await supabase.from('dairy_transfers')
    .update({ ...rest, ...(remarks != null ? { remarks } : {}), received_at: input.received_at ?? new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', id).eq('dairy_unit_id', dairyUnitId);
  if (error) throw new Error(error.message);
  return getOne(dairyUnitId, id);
}

/** Takes a receipt back (typed by mistake): the transfer is in transit again. */
export async function clearReceipt(dairyUnitId: string, id: number) {
  if (!(await getOne(dairyUnitId, id))) return null;
  const { error } = await supabase.from('dairy_transfers').update({
    status: 'in_transit', received_at: null, received_qty: null, received_fat_pct: null, received_snf_pct: null,
    received_gross_kg: null, received_tare_kg: null, received_ref: null, received_cells: null, updated_at: new Date().toISOString(),
  }).eq('id', id).eq('dairy_unit_id', dairyUnitId);
  if (error) throw new Error(error.message);
  return getOne(dairyUnitId, id);
}

export async function deleteTransfer(dairyUnitId: string, id: number): Promise<boolean> {
  const { error, count } = await supabase.from('dairy_transfers').delete({ count: 'exact' }).eq('id', id).eq('dairy_unit_id', dairyUnitId);
  if (error) throw new Error(error.message);
  return !!count;
}

/** Quantity sent per day for one product (feeds the ledger's "transferred to other dairies" column). */
export async function loadSentByDate(dairyUnitId: string, productId: number, to: string): Promise<Map<string, number>> {
  const { data, error } = await fetchAllPages<{ transfer_date: string; sent_qty: number }>((a, b) =>
    supabase.from('dairy_transfers').select('transfer_date, sent_qty')
      .eq('dairy_unit_id', dairyUnitId).eq('product_id', productId).lte('transfer_date', to).order('id').range(a, b));
  if (error) throw new Error(error.message);
  const out = new Map<string, number>();
  for (const r of data ?? []) out.set(String(r.transfer_date), (out.get(String(r.transfer_date)) ?? 0) + Number(r.sent_qty));
  return out;
}

export interface StockNowRow {
  product_id: number; code: string; name: string; unit: string;
  in_stock: number | null; opening_set: boolean; in_transit: number; as_of: string;
}

/** What the dairy holds of each product today (from its ledger) and what has left but is not yet acknowledged. */
const STOCK_FROM = '2020-01-01';
export async function loadStockNow(dairyUnitId: string, today: string): Promise<StockNowRow[]> {
  const products = await listProducts(dairyUnitId);
  const { data, error } = await supabase.from('dairy_transfers').select('product_id, sent_qty')
    .eq('dairy_unit_id', dairyUnitId).eq('status', 'in_transit');
  if (error) throw new Error(error.message);
  const transit = new Map<number, number>();
  for (const r of data ?? []) transit.set(r.product_id, (transit.get(r.product_id) ?? 0) + Number(r.sent_qty));
  // Only the milk held in the dairy is shown for now. With no opening balance set, the stock counts from zero:
  // accepted BMC receipts minus what was sent to other dairies and what was entered as disposals.
  const rows: StockNowRow[] = [];
  for (const p of products.filter((x) => x.code === 'WHOLE_MILK')) {
    const ledger = await loadLedger(dairyUnitId, p, STOCK_FROM, today);
    const last = ledger.days[ledger.days.length - 1];
    rows.push({
      product_id: p.id, code: p.code, name: p.name, unit: p.unit,
      in_stock: last ? last.cb : 0, opening_set: !!ledger.opening,
      in_transit: Math.round((transit.get(p.id) ?? 0) * 1000) / 1000, as_of: today,
    });
  }
  return rows;
}
