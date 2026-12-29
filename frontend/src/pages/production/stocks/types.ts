export interface Qty { kg: number; fat: number; snf: number; l: number; nos: number }
export interface DayProduct { id: number; code: string | null; name: string; unit: string; kind: string; opening: Qty; closing: Qty; in_kg: number; out_kg: number; in_l: number; out_l: number; in_nos: number; out_nos: number }

/** The figure of a quantity in the product's own unit. */
export const inUnit = (unit: string, q: Qty) => (unit.toLowerCase() === 'l' ? q.l : unit.toLowerCase() === 'nos' ? q.nos : q.kg);
export const movedIn = (p: DayProduct) => (p.unit.toLowerCase() === 'l' ? p.in_l : p.unit.toLowerCase() === 'nos' ? p.in_nos : p.in_kg);
export const movedOut = (p: DayProduct) => (p.unit.toLowerCase() === 'l' ? p.out_l : p.unit.toLowerCase() === 'nos' ? p.out_nos : p.out_kg);
export const unitName = (unit: string) => (unit.toLowerCase() === 'l' ? 'Lit' : unit.toLowerCase() === 'nos' ? 'Nos' : 'KG');
/** A product belongs on a short list when it holds stock or moved that day. */
export const active = (p: DayProduct) => [inUnit(p.unit, p.opening), inUnit(p.unit, p.closing), movedIn(p), movedOut(p)].some((v) => Math.abs(v) > 0.0005);
