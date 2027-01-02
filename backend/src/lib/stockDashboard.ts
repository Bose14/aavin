/**
 * The product dashboard of a period: for every product what it opened with, what came in, what was sold, sent and used,
 * and what is left, each with its fat and SNF; and the stock and sales of each day. Pure: no database.
 */
import { r3 } from './common';
import { countedQty, type LedgerRaw, type Qty } from './mfgClose';

export const BUCKETS = ['opening', 'received', 'made', 'returned', 'sales', 'despatch', 'used', 'other', 'closing'] as const;
export type Bucket = (typeof BUCKETS)[number];

const SALES = new Set(['DISPATCH', 'LOCAL_SALE', 'SALE_OTHER']);
const MADE = new Set(['PRODUCTION_OUTPUT', 'SEPARATION_OUTPUT', 'PROCESS_OUTPUT', 'PACKING_OUTPUT']);
const USED = new Set(['ISSUE_TO_PRODUCTION', 'SEPARATION_MILK_OUT', 'PROCESS_ISSUE', 'PACKING_MILK_OUT', 'CONSUMABLE_USED', 'USED_ITEM', 'TO_KHOA', 'CREAM_CONVERSION']);
const RECEIVED = new Set(['BMC_RECEIPT', 'RECEIPT', 'CONVERSION_IN']);
const OTHER = new Set(['PHYSICAL_ADJUSTMENT', 'LAB_SAMPLE', 'LAB_SAMPLE_OUT']);

/** Which column of the dashboard a ledger movement belongs to. */
export function bucketOf(type: string, qtyKg: number, qtyNos: number): Exclude<Bucket, 'closing'> {
  if (type === 'OPENING') return 'opening';
  if (SALES.has(type)) return 'sales';
  if (type.startsWith('DESPATCH_') || type === 'DAIRY_TRANSFER' || type === 'CONVERSION_OUT') return 'despatch';
  if (MADE.has(type)) return 'made';
  if (USED.has(type)) return 'used';
  if (type.startsWith('RETURN_')) return 'returned';
  if (RECEIVED.has(type)) return 'received';
  if (OTHER.has(type)) return 'other';
  return qtyKg < 0 || qtyNos < 0 ? 'used' : 'received';
}

/** Quantities that leave are shown as positive figures; "other" (adjustments, samples) keeps its sign. */
const LEAVES = new Set<Bucket>(['sales', 'despatch', 'used']);

export interface Figure { qty: number; fat: number; snf: number }
export interface DashProduct { id: number; code: string; name: string; unit: string; kind: string }
export interface DashRow extends DashProduct { figures: Record<Bucket, Figure> }
/** One product on one day: its stock and solids at the end of it, and what came in (own unit) and what left as sales / to unions. */
export interface DashDay { date: string; product_id: number; stock: number; sales: number; received: number; sold_ts: number; sent_ts: number; fat: number; snf: number }

const zero = (): Qty => ({ kg: 0, fat: 0, snf: 0, l: 0, nos: 0 });
const add = (a: Qty, r: LedgerRaw) => {
  a.kg += Number(r.qty_kg); a.fat += Number(r.kg_fat); a.snf += Number(r.kg_snf); a.l += Number(r.qty_l ?? 0); a.nos += Number(r.qty_nos ?? 0);
};

export function buildDashboard(rows: LedgerRaw[], products: DashProduct[], dates: string[]): { products: DashRow[]; days: DashDay[] } {
  const from = dates[0]; const to = dates[dates.length - 1];
  const out: DashRow[] = []; const days: DashDay[] = [];
  for (const p of products) {
    const own = rows.filter((r) => Number(r.product_id) === p.id && r.entry_date <= to).sort((a, b) => a.entry_date.localeCompare(b.entry_date));
    const sums = Object.fromEntries(BUCKETS.map((b) => [b, zero()])) as Record<Bucket, Qty>;
    const held = zero();
    let i = 0;
    for (; i < own.length && own[i].entry_date < from; i++) { add(sums.opening, own[i]); add(held, own[i]); }
    for (const date of dates) {
      const sold = zero(); const got = zero(); const sent = zero();
      for (; i < own.length && own[i].entry_date === date; i++) {
        const r = own[i]; const b = bucketOf(r.movement_type, Number(r.qty_kg), Number(r.qty_nos ?? 0));
        add(sums[b], r); add(held, r);
        if (b === 'sales') add(sold, r);
        if (b === 'received') add(got, r);
        if (b === 'despatch') add(sent, r);
      }
      days.push({ date, product_id: p.id, stock: countedQty(p.unit, held), sales: r3(0 - countedQty(p.unit, sold)),
        received: countedQty(p.unit, got), sold_ts: r3(0 - sold.fat - sold.snf), sent_ts: r3(0 - sent.fat - sent.snf), fat: r3(held.fat), snf: r3(held.snf) });
    }
    sums.closing = held;
    const figures = Object.fromEntries(BUCKETS.map((b) => {
      const sign = LEAVES.has(b) ? -1 : 1; const q = sums[b];
      return [b, { qty: r3(sign * countedQty(p.unit, q)) || 0, fat: r3(sign * q.fat) || 0, snf: r3(sign * q.snf) || 0 }];
    })) as Record<Bucket, Figure>;
    out.push({ ...p, figures });
  }
  return { products: out, days };
}
