import { num } from './common';
/**
 * Preparation chart calculation for a producible milk product (Delite first). Pure functions: every number the
 * planner does not type is derived here. Constants come from settings, never from code paths for one product.
 */

export interface ChartSettings {
  sg_a: number;          // 0.2
  sg_b: number;          // 0.36
  sg_div: number;        // 250
  cream_snf_div: number; // 11
}

export const DEFAULT_CHART_SETTINGS: ChartSettings = { sg_a: 0.2, sg_b: 0.36, sg_div: 250, cream_snf_div: 11 };

export interface ChartHeader {
  batch_litres: number;
  batch_sg: number;
  target_fat_pct: number;
  target_snf_pct: number;
  allowance_factor: number; // 100.2 = reference is target x 100.2 / 100
  /** OK when |DIFF| <= band % of the target kg of that solid */
  ok_band_pct: number;
}

export interface ChartLineInput {
  item_id: number | string;
  code?: string;
  qty_entered?: number | null;       // balancing line: null = take what the batch needs
  qty_uom: 'L' | 'kg';
  fat_pct: number;
  snf_pct?: number | null;           // ignored when snf_mode is cream_formula
  sg_mode: 'formula' | 'fixed';
  fixed_sg?: number | null;          // water = 1
  snf_mode: 'entered' | 'cream_formula';
  is_balancing?: boolean;
}

export interface ChartLineResult {
  item_id: number | string;
  code?: string;
  is_balancing: boolean;
  fat_pct: number;
  snf_pct: number;
  sg: number | null;
  qty_kg: number;
  qty_l: number | null;
  kg_fat: number;
  kg_snf: number;
}

export interface ChartResult {
  target_kg: number;
  target_kg_fat: number;
  target_kg_snf: number;
  reference_kg_fat: number;
  reference_kg_snf: number;
  lines: ChartLineResult[];
  /** Balancing ingredient on the chart, litres: what the planner typed, or what is needed when nothing is given */
  balancing_litres: number;
  /** What the batch needs of the balancing ingredient, litres (shown as the suggestion) */
  required_litres: number;
  total_kg: number;
  total_kg_fat: number;
  total_kg_snf: number;
  result_fat_pct: number;
  result_snf_pct: number;
  diff_fat: number;
  diff_snf: number;
  status: 'OK' | 'ADJUST';
  errors: string[];
}


/** SG of milk-like liquid from its fat and SNF %. */
export function specificGravity(fat: number, snf: number, s: ChartSettings = DEFAULT_CHART_SETTINGS): number {
  return 1 + (snf - (s.sg_a * fat + s.sg_b)) / s.sg_div;
}

/** SNF % of cream from its fat %. */
export function creamSnf(fat: number, s: ChartSettings = DEFAULT_CHART_SETTINGS): number {
  return (100 - fat) / s.cream_snf_div;
}

/** Batch SG a template starts from: the milk the batch should look like (target fat and SNF). */
export function defaultBatchSg(targetFat: number, targetSnf: number, s: ChartSettings = DEFAULT_CHART_SETTINGS): number {
  return specificGravity(targetFat, targetSnf, s);
}

export function validateChart(h: ChartHeader, lines: ChartLineInput[]): string[] {
  const errors: string[] = [];
  if (!(h.batch_litres > 0)) errors.push('Batch litres must be more than 0');
  if (!(h.batch_sg > 0)) errors.push('Batch SG must be more than 0');
  if (h.target_fat_pct < 0 || h.target_fat_pct > 100 || h.target_snf_pct < 0 || h.target_snf_pct > 100) errors.push('Target fat and SNF must be between 0 and 100');
  const balancing = lines.filter((l) => l.is_balancing);
  if (balancing.length !== 1) errors.push('Exactly one balancing ingredient is required');
  for (const l of lines) {
    const name = l.code ?? String(l.item_id);
    if (!l.is_balancing && num(l.qty_entered) < 0) errors.push(`${name}: quantity cannot be negative`);
    if (num(l.fat_pct) < 0 || num(l.fat_pct) > 100) errors.push(`${name}: fat % must be between 0 and 100`);
    if (l.snf_mode === 'entered' && (num(l.snf_pct) < 0 || num(l.snf_pct) > 100)) errors.push(`${name}: SNF % must be between 0 and 100`);
  }
  return errors;
}

export function calculateChart(h: ChartHeader, input: ChartLineInput[], s: ChartSettings = DEFAULT_CHART_SETTINGS): ChartResult {
  const errors = validateChart(h, input);
  const T = h.batch_litres * h.batch_sg;
  const targetKgFat = (T * h.target_fat_pct) / 100;
  const targetKgSnf = (T * h.target_snf_pct) / 100;

  const prepared = input.map((l) => {
    const fat = num(l.fat_pct);
    const snf = l.snf_mode === 'cream_formula' ? creamSnf(fat, s) : num(l.snf_pct);
    const sg = l.sg_mode === 'fixed' ? num(l.fixed_sg) || 1 : specificGravity(fat, snf, s);
    return { l, fat, snf, sg };
  });

  // Non-balancing lines first: litres x SG, or kg as typed (no SG needed for kg items)
  const lines: ChartLineResult[] = prepared.map(({ l, fat, snf, sg }) => {
    const balancing = Boolean(l.is_balancing);
    let qtyKg = 0;
    let qtyL: number | null = null;
    if (!balancing) {
      const q = num(l.qty_entered);
      if (l.qty_uom === 'kg') { qtyKg = q; qtyL = sg > 0 ? q / sg : null; } else { qtyL = q; qtyKg = q * sg; }
    }
    return { item_id: l.item_id, code: l.code, is_balancing: balancing, fat_pct: fat, snf_pct: snf, sg: l.qty_uom === 'kg' && l.sg_mode === 'formula' && !balancing ? null : sg, qty_kg: qtyKg, qty_l: qtyL, kg_fat: 0, kg_snf: 0 };
  });

  const others = lines.filter((l) => !l.is_balancing).reduce((a, l) => a + l.qty_kg, 0);
  const bal = lines.find((l) => l.is_balancing);
  let balancingLitres = 0;
  let requiredLitres = 0;
  if (bal) {
    const { sg, l } = prepared.find((p) => p.l.is_balancing)!;
    const needKg = T - others;
    requiredLitres = sg > 0 ? needKg / sg : 0;
    // the planner may split the milk between batches, so a typed quantity is kept as it is
    const typed = l.qty_entered == null ? null : num(l.qty_entered);
    bal.sg = sg;
    bal.qty_kg = typed == null ? needKg : l.qty_uom === 'kg' ? typed : typed * sg;
    bal.qty_l = sg > 0 ? bal.qty_kg / sg : 0;
    balancingLitres = bal.qty_l;
    if (needKg <= 0) errors.push('The other ingredients already weigh more than the batch; the balancing milk would be 0 or less');
    if (typed != null && typed < 0) errors.push(`${l.code ?? l.item_id}: quantity cannot be negative`);
  }
  for (const l of lines) { l.kg_fat = (l.qty_kg * l.fat_pct) / 100; l.kg_snf = (l.qty_kg * l.snf_pct) / 100; }

  const totalKg = lines.reduce((a, l) => a + l.qty_kg, 0);
  const totalKgFat = lines.reduce((a, l) => a + l.kg_fat, 0);
  const totalKgSnf = lines.reduce((a, l) => a + l.kg_snf, 0);
  const referenceFat = (targetKgFat * h.allowance_factor) / 100;
  const referenceSnf = (targetKgSnf * h.allowance_factor) / 100;
  const diffFat = totalKgFat - referenceFat;
  const diffSnf = totalKgSnf - referenceSnf;
  const band = (x: number) => (Math.abs(x) * h.ok_band_pct) / 100;
  const ok = Math.abs(diffFat) <= band(targetKgFat) && Math.abs(diffSnf) <= band(targetKgSnf);

  return {
    target_kg: T, target_kg_fat: targetKgFat, target_kg_snf: targetKgSnf,
    reference_kg_fat: referenceFat, reference_kg_snf: referenceSnf,
    lines, balancing_litres: balancingLitres, required_litres: requiredLitres,
    total_kg: totalKg, total_kg_fat: totalKgFat, total_kg_snf: totalKgSnf,
    result_fat_pct: totalKg ? (totalKgFat / totalKg) * 100 : 0,
    result_snf_pct: totalKg ? (totalKgSnf / totalKg) * 100 : 0,
    diff_fat: diffFat, diff_snf: diffSnf,
    status: ok && errors.length === 0 ? 'OK' : 'ADJUST',
    errors,
  };
}

/**
 * "Suggest": the exact milk, skim and SMP kg that give the target fat and SNF at the batch weight
 * (3 equations: mass, fat, SNF). The planner still types the final quantities.
 */
export function suggestMix(
  h: ChartHeader,
  milk: { fat: number; snf: number },
  skim: { fat: number; snf: number },
  smp: { fat: number; snf: number },
): { milk_kg: number; skim_kg: number; smp_kg: number } | null {
  const T = h.batch_litres * h.batch_sg;
  const F = (T * h.target_fat_pct) / 100;
  const S = (T * h.target_snf_pct) / 100;
  // [1 1 1; fm fs fp; sm ss sp] x = [T F S]  (fat/snf as fractions)
  const a = [[1, 1, 1], [milk.fat / 100, skim.fat / 100, smp.fat / 100], [milk.snf / 100, skim.snf / 100, smp.snf / 100]];
  const b = [T, F, S];
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(a);
  if (Math.abs(d) < 1e-12) return null;
  const col = (i: number) => a.map((row, r) => row.map((v, c) => (c === i ? b[r] : v)));
  const x = [det(col(0)) / d, det(col(1)) / d, det(col(2)) / d];
  if (x.some((v) => v < 0)) return null;
  return { milk_kg: x[0], skim_kg: x[1], smp_kg: x[2] };
}
