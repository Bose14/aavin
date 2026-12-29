import { r3 } from './common';
export interface Qty { kg: number; fat: number; snf: number; l: number; nos: number }
const zero = (): Qty => ({ kg: 0, fat: 0, snf: 0, l: 0, nos: 0 });
const add = (a: Qty, b: Qty): Qty => ({ kg: a.kg + b.kg, fat: a.fat + b.fat, snf: a.snf + b.snf, l: a.l + b.l, nos: a.nos + b.nos });

export interface LedgerRaw { product_id: number; entry_date: string; movement_type: string; qty_kg: number; kg_fat: number; kg_snf: number; qty_l: number | null; qty_nos: number }
export interface DailyRow { product_id: number; opening: Qty; moves: Record<string, Qty>; in_kg: number; out_kg: number; in_l: number; out_l: number; in_nos: number; out_nos: number; closing: Qty }

/** The daily ledger for one date: opening (everything before), the day's movements by type, closing. */
export function dailyLedger(rows: LedgerRaw[], date: string, productIds: number[]): DailyRow[] {
  const by = new Map<number, DailyRow>();
  for (const id of productIds) by.set(id, { product_id: id, opening: zero(), moves: {}, in_kg: 0, out_kg: 0, in_l: 0, out_l: 0, in_nos: 0, out_nos: 0, closing: zero() });
  for (const r of rows) {
    const d = by.get(Number(r.product_id));
    if (!d || r.entry_date > date) continue;
    const q: Qty = { kg: Number(r.qty_kg), fat: Number(r.kg_fat), snf: Number(r.kg_snf), l: Number(r.qty_l ?? 0), nos: Number(r.qty_nos ?? 0) };
    if (r.entry_date < date) d.opening = add(d.opening, q);
    else {
      d.moves[r.movement_type] = add(d.moves[r.movement_type] ?? zero(), q);
      if (q.kg >= 0) d.in_kg += q.kg; else d.out_kg += -q.kg;
      // the same day's movement counted in litres and in Nos, for products that are kept in those units
      if (q.l >= 0) d.in_l += q.l; else d.out_l += -q.l;
      if (q.nos >= 0) d.in_nos += q.nos; else d.out_nos += -q.nos;
    }
  }
  for (const d of by.values()) {
    let c = d.opening;
    for (const m of Object.values(d.moves)) c = add(c, m);
    d.closing = c;
    const round = (q: Qty): Qty => ({ kg: r3(q.kg), fat: r3(q.fat), snf: r3(q.snf), l: r3(q.l), nos: r3(q.nos) });
    d.opening = round(d.opening); d.closing = round(d.closing); d.in_kg = r3(d.in_kg); d.out_kg = r3(d.out_kg); d.in_l = r3(d.in_l); d.out_l = r3(d.out_l); d.in_nos = r3(d.in_nos); d.out_nos = r3(d.out_nos);
    for (const k of Object.keys(d.moves)) d.moves[k] = round(d.moves[k]);
  }
  return [...by.values()];
}

/** The quantity that is counted physically, in the product's own unit. */
export function countedQty(unit: string, q: Qty): number {
  const u = unit.toLowerCase();
  return r3(u === 'l' ? q.l : u === 'nos' ? q.nos : q.kg);
}

/** Ledger row that brings the system stock to the physical count. Fat and SNF follow the stock's own average. */
export function adjustmentRow(productId: number, unit: string, diff: number, stock: Qty, note: string) {
  const u = unit.toLowerCase();
  const base = u === 'l' ? stock.l : u === 'nos' ? stock.nos : stock.kg;
  const s = base > 0 ? diff / base : 0;
  const kg = u === 'kg' ? diff : stock.kg * s;
  return {
    product_id: productId, movement_type: 'PHYSICAL_ADJUSTMENT', qty_kg: r3(kg), kg_fat: r3(stock.fat * s), kg_snf: r3(stock.snf * s),
    qty_l: u === 'l' ? r3(diff) : r3(stock.l * s), qty_nos: u === 'nos' ? r3(diff) : r3(stock.nos * s), note,
  };
}

export interface TrendDay { date: string; in_kg: number; out_kg: number; fat_kg: number; snf_kg: number }
/** For each of the given dates (oldest first): the KG that came in and went out that day, and the fat and SNF held at the end of it. */
export function stockTrend(rows: LedgerRaw[], dates: string[]): TrendDay[] {
  return dates.map((date) => {
    const t = { date, in_kg: 0, out_kg: 0, fat_kg: 0, snf_kg: 0 };
    for (const r of rows) {
      if (r.entry_date > date) continue;
      t.fat_kg += Number(r.kg_fat); t.snf_kg += Number(r.kg_snf);
      if (r.entry_date !== date) continue;
      const kg = Number(r.qty_kg);
      if (kg >= 0) t.in_kg += kg; else t.out_kg -= kg;
    }
    return { date, in_kg: r3(t.in_kg), out_kg: r3(t.out_kg), fat_kg: r3(t.fat_kg), snf_kg: r3(t.snf_kg) };
  });
}
