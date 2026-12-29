import { r3 } from './common';
import { DEFAULT_NORMS } from './normDefs';
import { creamSnf, specificGravity } from './prepChart';
import type { ChartSettings } from './prepChart';

export interface CreamLot { litres: number; fat_pct: number; snf_pct: number | null }
export interface SepInput { milk_l: number; milk_fat_pct: number; milk_snf_pct: number; cream: CreamLot[] }
export interface SepCalc {
  milk_sg: number; milk_kg: number; milk_kg_fat: number; milk_kg_snf: number;
  cream_l: number; cream_kg: number; cream_kg_fat: number; cream_kg_snf: number;
  skim_l: number; skim_kg: number; skim_kg_fat: number; skim_kg_snf: number; skim_sg: number; skim_fat_pct: number; skim_snf_pct: number;
  /** Fat that stayed in the skim milk (the "fat loss" of the separation act chart). */
  fat_loss_kg: number;
  /** SNF % of each cream lot as entered (same order), from the cream formula: shown on the screen, never typed. */
  cream_snf_pct: number[];
  /** The separation act chart's check: the whole milk the cream's fat points to (not what was typed). */
  check_milk_l: number; check_skim_l: number; norm_fat_loss_kg: number; check_milk_with_loss_l: number;
  errors: string[];
}
export interface SepCheckNorms { sep_fat_loss_pct: number; sep_milk_density: number }

/**
 * Separation act chart. The whole milk is weighed from its litres and SG (from fat and SNF); each cream lot the same.
 * Skim litres are whole milk litres less cream litres; skim kg, fat and SNF are what is left of the whole milk after the
 * cream, so fat and SNF are always conserved and the skim fat % / SNF % are calculated from those totals.
 */
export function sepCalc(i: SepInput, s: ChartSettings, k: SepCheckNorms = { sep_fat_loss_pct: DEFAULT_NORMS.sep_fat_loss_pct, sep_milk_density: DEFAULT_NORMS.sep_milk_density }): SepCalc {
  const errors: string[] = [];
  const milkSg = specificGravity(i.milk_fat_pct, i.milk_snf_pct, s);
  const milkKg = i.milk_l * milkSg;
  const milkFat = (milkKg * i.milk_fat_pct) / 100; const milkSnf = (milkKg * i.milk_snf_pct) / 100;
  let cl = 0; let ck = 0; let cf = 0; let cs = 0;
  for (const l of i.cream) {
    if (!(l.litres > 0)) continue;
    const snf = l.snf_pct == null ? creamSnf(l.fat_pct, s) : l.snf_pct;
    const kg = l.litres * specificGravity(l.fat_pct, snf, s);
    cl += l.litres; ck += kg; cf += (kg * l.fat_pct) / 100; cs += (kg * snf) / 100;
  }
  // skim = whole milk less cream, taken from the rounded figures so the three ledger rows balance exactly
  const skimL = r3(i.milk_l - cl); const skimKg = r3(r3(milkKg) - r3(ck)); const skimFat = r3(r3(milkFat) - r3(cf)); const skimSnf = r3(r3(milkSnf) - r3(cs));
  if (!(i.milk_l > 0)) errors.push('Enter the whole milk used (Lit).');
  if (i.milk_fat_pct < 0 || i.milk_fat_pct > 100 || i.milk_snf_pct < 0 || i.milk_snf_pct > 100) errors.push('Fat and SNF must be between 0 and 100.');
  if (!(cl > 0)) errors.push('Enter the cream obtained (Lit).');
  if (cl >= i.milk_l && i.milk_l > 0) errors.push('The cream is as much as the whole milk. Check the litres.');
  if (skimFat < -0.0005) errors.push('The cream has more fat than the whole milk. Check the fat % of the milk and the cream.');
  if (skimSnf < -0.0005) errors.push('The cream has more SNF than the whole milk. Check the SNF % of the milk and the cream.');
  // As the sheet's act chart: whole milk = cream fat kg / milk fat % / milk SG; with the fat loss norm added to the cream fat, over the milk density
  const lossKg = (cf * k.sep_fat_loss_pct) / 100;
  const checkMilk = i.milk_fat_pct > 0 && milkSg > 0 ? Math.round((cf / i.milk_fat_pct / milkSg) * 100) : 0;
  const checkWithLoss = i.milk_fat_pct > 0 && k.sep_milk_density > 0 ? Math.round((((cf + lossKg) / i.milk_fat_pct / k.sep_milk_density) * 100)) : 0;
  return {
    cream_snf_pct: i.cream.map((l) => (l.fat_pct > 0 ? creamSnf(l.fat_pct, s) : 0)),
    check_milk_l: checkMilk, check_skim_l: checkMilk - r3(cl), norm_fat_loss_kg: r3(lossKg), check_milk_with_loss_l: checkWithLoss,
    milk_sg: milkSg, milk_kg: r3(milkKg), milk_kg_fat: r3(milkFat), milk_kg_snf: r3(milkSnf),
    cream_l: r3(cl), cream_kg: r3(ck), cream_kg_fat: r3(cf), cream_kg_snf: r3(cs),
    skim_l: skimL, skim_kg: skimKg, skim_kg_fat: skimFat, skim_kg_snf: skimSnf,
    skim_sg: skimL > 0 ? skimKg / skimL : 0, skim_fat_pct: skimKg > 0 ? (skimFat / skimKg) * 100 : 0, skim_snf_pct: skimKg > 0 ? (skimSnf / skimKg) * 100 : 0,
    fat_loss_kg: skimFat, errors,
  };
}

export interface SepLedgerRow { product_id: number; movement_type: string; qty_kg: number; kg_fat: number; kg_snf: number; qty_l: number; qty_nos: number; note: string }

/** Whole milk out, skim milk and cream in; the three rows balance in kg, fat and SNF. */
export function sepRows(no: string, c: SepCalc, ids: { milk: number; skim: number; cream: number }): SepLedgerRow[] {
  return [
    { product_id: ids.milk, movement_type: 'SEPARATION_MILK_OUT', qty_kg: -c.milk_kg, kg_fat: -c.milk_kg_fat, kg_snf: -c.milk_kg_snf, qty_l: -r3(c.skim_l + c.cream_l), qty_nos: 0, note: no },
    { product_id: ids.skim, movement_type: 'SEPARATION_OUTPUT', qty_kg: c.skim_kg, kg_fat: c.skim_kg_fat, kg_snf: c.skim_kg_snf, qty_l: c.skim_l, qty_nos: 0, note: no },
    { product_id: ids.cream, movement_type: 'SEPARATION_OUTPUT', qty_kg: c.cream_kg, kg_fat: c.cream_kg_fat, kg_snf: c.cream_kg_snf, qty_l: c.cream_l, qty_nos: 0, note: no },
  ];
}
