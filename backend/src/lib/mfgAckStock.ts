/**
 * Whole Milk stock of the Delite ledger follows the milk the BMCs sent (DMR / invoice quantity) on the loads the dairy acknowledged, less the whole milk it
 * sent to other dairies. Both come from the same sources as the Product Ledgers' automatic columns (Milk ACK and the
 * dairy transfers), so the two ledgers agree on what was received and sent.
 *
 * No opening is needed: the count starts with the dairy's first tanker in the app, so every acknowledged load shows in the
 * stock as it is acknowledged. An opening set in Product Ledgers (or an older OPENING entry) still moves the start to its date.
 * Milk imported as Milk ACK history is not counted. Posted rows are never edited: each run adds only the difference between what the sources say now
 * and what has already been posted for that source day (a correction is a new row). A source day that is already
 * closed is corrected on a later open date.
 */
import { supabase } from '../supabase';
import { loadAckDays } from './milkAckData';
import { actualLine } from './mfgBatch';
import { addDays, r3, todayIst } from './common';
import type { AckLike } from './productionLedger';

export interface AutoQty { kg: number; kg_fat: number; kg_snf: number; l: number }
const zero = (): AutoQty => ({ kg: 0, kg_fat: 0, kg_snf: 0, l: 0 });

export const RECEIPT_TYPE = 'BMC_RECEIPT';
export const TRANSFER_TYPE = 'DAIRY_TRANSFER';
export const sourceNote = (type: string, date: string) => `${type === RECEIPT_TYPE ? 'ACK' : 'TRANSFER'} ${date}`;

export type AckStockRow = AckLike;

/** Milk received from BMCs per day on the DMR / invoice quantity of the acknowledged loads (the same rows as the Daily Statement). */
export function receiptsByDate(rows: AckStockRow[]): Map<string, AutoQty> {
  const out = new Map<string, AutoQty>();
  for (const r of rows) {
    if (r.is_total || r.kind !== 'BMC' || !r.acked || !((r.qty ?? 0) > 0)) continue;
    const d = out.get(r.date) ?? zero();
    d.l += r.qty ?? 0;
    d.kg += r.kg ?? 0;
    d.kg_fat += r.kg_fat ?? 0;
    d.kg_snf += r.kg_snf ?? 0;
    out.set(r.date, d);
  }
  return round(out);
}

export interface SentRow { transfer_date: string; sent_qty: number; sent_fat_pct: number | null; sent_snf_pct: number | null }

/** Whole milk sent to other dairies per day (litres through the SG formula, as a typed stock entry does). */
export function sentByDate(rows: SentRow[]): Map<string, AutoQty> {
  const out = new Map<string, AutoQty>();
  for (const r of rows) {
    const qty = Number(r.sent_qty);
    if (!(qty > 0)) continue;
    const l = actualLine({ qty_uom: 'L', qty, fat_pct: Number(r.sent_fat_pct ?? 0), snf_pct: Number(r.sent_snf_pct ?? 0), sg_mode: 'formula', snf_mode: 'entered' });
    const d = out.get(r.transfer_date) ?? zero();
    d.l += l.l; d.kg += l.kg; d.kg_fat += l.kg_fat; d.kg_snf += l.kg_snf;
    out.set(r.transfer_date, d);
  }
  return round(out);
}

function round(m: Map<string, AutoQty>): Map<string, AutoQty> {
  for (const d of m.values()) { d.l = r3(d.l); d.kg = r3(d.kg); d.kg_fat = r3(d.kg_fat); d.kg_snf = r3(d.kg_snf); }
  return m;
}

export interface AutoRow { source_date: string; qty_kg: number; kg_fat: number; kg_snf: number; qty_l: number }

/** What still has to be posted: the sources' figure per day (signed, receipts in and transfers out) less what is posted already. */
export function missingRows(target: Map<string, AutoQty>, posted: Map<string, AutoQty>, sign: 1 | -1): AutoRow[] {
  const out: AutoRow[] = [];
  const dates = new Set([...target.keys(), ...posted.keys()]);
  for (const date of [...dates].sort()) {
    const t = target.get(date) ?? zero();
    const p = posted.get(date) ?? zero();
    const row = { source_date: date, qty_kg: r3(sign * t.kg - p.kg), kg_fat: r3(sign * t.kg_fat - p.kg_fat), kg_snf: r3(sign * t.kg_snf - p.kg_snf), qty_l: r3(sign * t.l - p.l) };
    if (Math.abs(row.qty_kg) > 0.0005 || Math.abs(row.kg_fat) > 0.0005 || Math.abs(row.kg_snf) > 0.0005 || Math.abs(row.qty_l) > 0.0005) out.push(row);
  }
  return out;
}

/** The date a row is posted on: its source day, or the first open day when that day has been closed. */
export function postingDate(sourceDate: string, lastClosed: string | null, today: string): string {
  if (!lastClosed || sourceDate > lastClosed) return sourceDate;
  const next = addDays(lastClosed, 1);
  return today > next ? today : next;
}

/** The day the Whole Milk count starts: an opening if there is one (the earliest), else the dairy's first tanker. */
export function wholeMilkStart(openings: Array<string | null | undefined>, firstTrip: string | null | undefined): string | null {
  const dates = openings.filter((d): d is string => !!d).map(String).sort();
  return dates[0] ?? (firstTrip ? String(firstTrip) : null);
}

const running = new Map<string, Promise<number>>();
const lastRun = new Map<string, number>();
const MIN_GAP_MS = 60_000;

/**
 * Brings the Whole Milk stock up to date with Milk ACK and the transfers. Does nothing until the dairy has a tanker. Returns the number of rows added. `force` ignores the one-minute gap between runs (used before posting).
 */
export function syncWholeMilkStock(unit: string, force = false): Promise<number> {
  const busy = running.get(unit);
  if (busy) return busy;
  if (!force && Date.now() - (lastRun.get(unit) ?? 0) < MIN_GAP_MS) return Promise.resolve(0);
  const p = run(unit).catch((e) => { console.error('[mfg] whole milk sync failed', (e as Error).message); return 0; })
    .finally(() => { running.delete(unit); lastRun.set(unit, Date.now()); });
  running.set(unit, p);
  return p;
}

async function run(unit: string): Promise<number> {
  const { data: prod, error: pe } = await supabase.from('production_products').select('id').eq('dairy_unit_id', unit).eq('code', 'WHOLE_MILK').not('kind', 'is', null).limit(1).maybeSingle();
  if (pe) throw new Error(pe.message);
  if (!prod) return 0;
  const productId = Number(prod.id);

  const [stockOpen, ledgerOpen, firstTrip] = await Promise.all([
    supabase.from('mfg_stock_ledger').select('entry_date').eq('dairy_unit_id', unit).eq('product_id', productId).eq('movement_type', 'OPENING').order('entry_date').limit(1),
    supabase.from('production_ledger_openings').select('as_of').eq('product_id', productId).maybeSingle(),
    supabase.from('tanker_trips').select('trip_date').eq('dairy_unit_id', unit).neq('status', 'cancelled').order('trip_date').limit(1),
  ]);
  if (firstTrip.error) throw new Error(firstTrip.error.message);
  if (stockOpen.error) throw new Error(stockOpen.error.message);
  if (ledgerOpen.error) throw new Error(ledgerOpen.error.message);
  const start = wholeMilkStart([stockOpen.data?.[0]?.entry_date, ledgerOpen.data?.as_of], firstTrip.data?.[0]?.trip_date);
  if (!start) return 0;
  const today = todayIst();

  const [days, sent, posted, close] = await Promise.all([
    loadAckDays(unit, start, today),
    supabase.from('dairy_transfers').select('transfer_date, sent_qty, sent_fat_pct, sent_snf_pct').eq('dairy_unit_id', unit).eq('product_id', productId).gte('transfer_date', start).lte('transfer_date', today),
    supabase.from('mfg_stock_ledger').select('movement_type, note, qty_kg, kg_fat, kg_snf, qty_l').eq('dairy_unit_id', unit).eq('product_id', productId).in('movement_type', [RECEIPT_TYPE, TRANSFER_TYPE]),
    supabase.from('mfg_day_close').select('close_date').eq('dairy_unit_id', unit).eq('status', 'confirmed').order('close_date', { ascending: false }).limit(1),
  ]);
  if (sent.error) throw new Error(sent.error.message);
  if (posted.error) throw new Error(posted.error.message);
  if (close.error) throw new Error(close.error.message);

  const postedBy = { [RECEIPT_TYPE]: new Map<string, AutoQty>(), [TRANSFER_TYPE]: new Map<string, AutoQty>() };
  for (const r of posted.data ?? []) {
    const m = postedBy[r.movement_type as typeof RECEIPT_TYPE | typeof TRANSFER_TYPE];
    const date = String(r.note ?? '').split(' ')[1];
    if (!m || !date) continue;
    const d = m.get(date) ?? zero();
    d.kg += Number(r.qty_kg); d.kg_fat += Number(r.kg_fat); d.kg_snf += Number(r.kg_snf); d.l += Number(r.qty_l ?? 0);
    m.set(date, d);
  }
  const lastClosed = close.data?.[0]?.close_date ? String(close.data[0].close_date) : null;
  const todo: Array<AutoRow & { type: string }> = [
    ...missingRows(receiptsByDate(days.flatMap((d) => d.rows) as AckStockRow[]), postedBy[RECEIPT_TYPE], 1).map((r) => ({ ...r, type: RECEIPT_TYPE })),
    ...missingRows(sentByDate((sent.data ?? []) as SentRow[]), postedBy[TRANSFER_TYPE], -1).map((r) => ({ ...r, type: TRANSFER_TYPE })),
  ].filter((r) => r.source_date >= start);
  if (todo.length === 0) return 0;

  const { error } = await supabase.from('mfg_stock_ledger').insert(todo.map((r) => ({
    dairy_unit_id: unit, entry_date: postingDate(r.source_date, lastClosed, today), product_id: productId,
    qty_kg: r.qty_kg, kg_fat: r.kg_fat, kg_snf: r.kg_snf, qty_l: r.qty_l, movement_type: r.type,
    doc_type: r.type === RECEIPT_TYPE ? 'ack' : 'transfer', note: sourceNote(r.type, r.source_date),
  })));
  if (error) throw new Error(error.message);
  return todo.length;
}
