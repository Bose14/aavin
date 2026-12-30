/** What changed in an edit of a vehicle trip, and the stock rows that undo an earlier loading (pure: no database). */
import { num, r3 } from './common';

export interface Change { field: string; from: string; to: string }
/** The fields whose shown value differs; a blank value is shown as "-". */
export function changes(before: Record<string, unknown>, after: Record<string, unknown>): Change[] {
  const show = (v: unknown) => (v == null || v === '' ? '-' : String(v));
  return Object.keys(after).filter((k) => show(before[k]) !== show(after[k])).map((k) => ({ field: k, from: show(before[k]), to: show(after[k]) }));
}

export interface PostedRow { product_id: number; movement_type: string; entry_date: string; qty_kg: unknown; kg_fat: unknown; kg_snf: unknown; qty_l: unknown; qty_nos: unknown }
/** Posted rows are never edited: the net of what a trip posted, with the sign turned, per product, movement and date. */
export function reversalRows(posted: PostedRow[]) {
  const net = new Map<string, { product_id: number; movement_type: string; entry_date: string; qty_kg: number; kg_fat: number; kg_snf: number; qty_l: number; qty_nos: number }>();
  for (const r of posted) {
    const key = `${r.product_id}|${r.movement_type}|${r.entry_date}`;
    const c = net.get(key) ?? { product_id: Number(r.product_id), movement_type: r.movement_type, entry_date: r.entry_date, qty_kg: 0, kg_fat: 0, kg_snf: 0, qty_l: 0, qty_nos: 0 };
    c.qty_kg -= num(r.qty_kg); c.kg_fat -= num(r.kg_fat); c.kg_snf -= num(r.kg_snf); c.qty_l -= num(r.qty_l); c.qty_nos -= num(r.qty_nos);
    net.set(key, c);
  }
  return [...net.values()].map((c) => ({ ...c, qty_kg: r3(c.qty_kg), kg_fat: r3(c.kg_fat), kg_snf: r3(c.kg_snf), qty_l: r3(c.qty_l), qty_nos: r3(c.qty_nos) }))
    .filter((c) => [c.qty_kg, c.kg_fat, c.kg_snf, c.qty_l, c.qty_nos].some((v) => v !== 0));
}
