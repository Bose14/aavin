/**
 * Curd sachets (100 g, 120 g, 500 g): pure maths of the sachet production entry, no database.
 * The milk used is worked back from the sachets: milk kg = sachet kg / (1 - process loss), litres = kg / SG, and compared with the milk
 * actually issued. Film used is compared with the standard grams per sachet. See docs/curd-sachet-flow.md.
 */
import { r2, r3 } from './common';
import type { Row, StockAvg } from './mfgPack';

export const SACHET_SIZES = [100, 120, 500] as const;
export const MAX_SACHETS = 10_000_000;

export interface SachetNorms { sg: number; loss_pct: number; film_g: Record<number, number> }
export interface SachetLineIn { size_g: number; nos: number; film_kg: number }
export interface SachetLine extends SachetLineIn { kg: number; film_std_kg: number; film_diff_kg: number; film_loss_pct: number | null }
export interface SachetResult {
  sg: number; lines: SachetLine[]; total_nos: number; total_kg: number; back_kg: number; back_l: number; issued_l: number; diff_l: number; yield_pct: number | null;
  film_kg: number; film_std_kg: number; film_loss_pct: number | null; errors: string[];
}

export function sachetCalc(issuedL: number, input: SachetLineIn[], norms: SachetNorms): SachetResult {
  const errors: string[] = [];
  const sg = norms.sg > 0 ? norms.sg : 1.043;
  const seen = new Set<number>();
  const lines: SachetLine[] = [];
  for (const i of input) {
    if (!(SACHET_SIZES as readonly number[]).includes(i.size_g)) { errors.push('Choose a sachet size.'); continue; }
    if (seen.has(i.size_g)) { errors.push(`The ${i.size_g} g sachet is entered twice.`); continue; }
    seen.add(i.size_g);
    const nos = Math.round(i.nos); const film = i.film_kg;
    if (nos < 0 || nos > MAX_SACHETS || film < 0) { errors.push(`Check the ${i.size_g} g figures: they cannot be negative.`); continue; }
    if (nos === 0 && film === 0) continue;
    const kg = r3((nos * i.size_g) / 1000);
    const rawStd = (nos * (norms.film_g[i.size_g] ?? 0)) / 1000;
    const std = r3(rawStd);
    lines.push({ size_g: i.size_g, nos, film_kg: r3(film), kg, film_std_kg: std, film_diff_kg: r3(film - rawStd), film_loss_pct: film > 0 ? r2(((film - rawStd) / film) * 100) : null });
  }
  if (!lines.some((l) => l.nos > 0)) errors.push('Enter the sachets made.');
  if (!(issuedL > 0)) errors.push('Enter the curd milk issued.');
  const total_nos = lines.reduce((a, l) => a + l.nos, 0);
  const total_kg = r3(lines.reduce((a, l) => a + l.kg, 0));
  const back_kg = r3(total_kg / (1 - norms.loss_pct / 100));
  const back_l = r3(back_kg / sg);
  const film_kg = r3(lines.reduce((a, l) => a + l.film_kg, 0));
  const film_std_kg = r3(lines.reduce((a, l) => a + l.film_std_kg, 0));
  const diff_l = r3(issuedL - back_l);
  return {
    sg: Math.round(sg * 1e5) / 1e5, lines, total_nos, total_kg, back_kg, back_l, issued_l: r3(issuedL), diff_l, yield_pct: back_l > 0 ? r2((diff_l / back_l) * 100) : null,
    film_kg, film_std_kg, film_loss_pct: film_kg > 0 ? r2(((film_kg - film_std_kg) / film_kg) * 100) : null, errors,
  };
}

export interface MilkProduct { id: number; code: string; name: string; kind: string | null; is_active: boolean }
/**
 * The products sachet curd can be packed from: Sachet Curd Milk and any other curd a dairy makes through its own preparation chart
 * (for example "CURD"). Cup curd milk (Toned Milk) is not one of them.
 */
export const isCurdMilk = (p: { code: string; name: string; kind: string | null }) => p.kind === 'milk_variant' && p.code !== 'TONED_MILK' && /curd/i.test(`${p.code} ${p.name}`);
export const curdMilkSources = (products: MilkProduct[]): MilkProduct[] => products
  .filter((p) => p.is_active && isCurdMilk(p))
  .sort((a, b) => Number(b.code === 'SACHET_CURD') - Number(a.code === 'SACHET_CURD') || a.id - b.id);

export interface SachetIds { milk: number; sachet: Record<number, number>; film: Record<number, number> }

/**
 * Ledger rows of one entry: the curd milk issued leaves at the stock's own fat / SNF per litre ("to packing"), each sachet size comes in
 * (Nos and its weight, with its share of the milk's fat and SNF by weight) and the film used of each size is taken from its own film stock.
 */
export function sachetRows(no: string, ids: SachetIds, r: SachetResult, milk: StockAvg): Row[] {
  if (!(milk.qty_l > 0)) throw new Error('There is no stock of this curd to pack. Make the curd first, or choose the curd that is in stock.');
  // the screen shows stock to one decimal: typing that figure (958.4 for 958.359 L) means "all of it", not more than there is
  const over = r.issued_l - milk.qty_l;
  const issuedL = over > 0 && over <= 0.05 ? milk.qty_l : r.issued_l;
  const share = issuedL / milk.qty_l;
  const milkKg = milk.qty_kg * share; const fat = milk.kg_fat * share; const snf = milk.kg_snf * share;
  const rows: Row[] = [{ product_id: ids.milk, movement_type: 'PACKING_MILK_OUT', qty_kg: -r3(milkKg), kg_fat: -r3(fat), kg_snf: -r3(snf), qty_l: -r3(issuedL), qty_nos: 0, note: no }];
  for (const l of r.lines) {
    const f = r.total_kg > 0 ? l.kg / r.total_kg : 0;
    if (l.nos > 0) rows.push({ product_id: ids.sachet[l.size_g], movement_type: 'PACKING_OUTPUT', qty_kg: l.kg, kg_fat: r3(fat * f), kg_snf: r3(snf * f), qty_l: null, qty_nos: l.nos, note: no });
    if (l.film_kg > 0) rows.push({ product_id: ids.film[l.size_g], movement_type: 'CONSUMABLE_USED', qty_kg: -l.film_kg, kg_fat: 0, kg_snf: 0, qty_l: null, qty_nos: 0, note: no });
  }
  return rows;
}
