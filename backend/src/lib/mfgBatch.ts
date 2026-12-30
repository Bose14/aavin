/**
 * Production batch maths: what was really used, what came out, and the loss or gain. Pure functions.
 * Every stock movement carries quantity (kg), fat (kg) and SNF (kg).
 */
import { creamSnf, specificGravity, DEFAULT_CHART_SETTINGS, type ChartSettings } from './prepChart';

export interface ActualInput {
  qty_uom: 'L' | 'kg';
  qty: number;                       // what was really used, in qty_uom
  fat_pct: number;
  snf_pct: number;
  sg_mode: 'formula' | 'fixed';
  fixed_sg?: number | null;
  snf_mode: 'entered' | 'cream_formula';
}

export interface ActualLine { sg: number; snf_pct: number; kg: number; l: number; kg_fat: number; kg_snf: number }

export function actualLine(i: ActualInput, s: ChartSettings = DEFAULT_CHART_SETTINGS): ActualLine {
  const snf = i.snf_mode === 'cream_formula' ? creamSnf(i.fat_pct, s) : i.snf_pct;
  const sg = i.sg_mode === 'fixed' ? i.fixed_sg || 1 : specificGravity(i.fat_pct, snf, s);
  const kg = i.qty_uom === 'kg' ? i.qty : i.qty * sg;
  const l = i.qty_uom === 'L' ? i.qty : sg > 0 ? i.qty / sg : 0;
  return { sg, snf_pct: snf, kg, l, kg_fat: (kg * i.fat_pct) / 100, kg_snf: (kg * snf) / 100 };
}

/**
 * The line a batch starts with: what the chart asked for. The balancing milk is always carried in litres (the chart's
 * litres), also when its template ingredient is in KG; the other lines keep the unit and quantity typed on the chart.
 */
export function startLine(c: { is_balancing: boolean; qty_uom: 'L' | 'kg'; qty_l: number; qty_entered: number }, i: Omit<ActualInput, 'qty_uom' | 'qty'>, s: ChartSettings = DEFAULT_CHART_SETTINGS) {
  const qty_uom: 'L' | 'kg' = c.is_balancing ? 'L' : c.qty_uom;
  const entered = c.is_balancing ? c.qty_l : c.qty_entered;
  return { qty_uom, entered, ...actualLine({ ...i, qty_uom, qty: entered }, s) };
}

export interface BatchTotals {
  in_kg: number; in_kg_fat: number; in_kg_snf: number;
  out_kg: number; out_l: number; out_fat_pct: number; out_snf_pct: number; out_kg_fat: number; out_kg_snf: number; out_sg: number;
  sample_kg: number; sample_kg_fat: number; sample_kg_snf: number;
  loss_fat: number; loss_snf: number; loss_fat_pct: number; loss_snf_pct: number;
}

/**
 * Output is the mass that went in. Its fat and SNF come from the post-production lab test, or from the chart result
 * when no test was entered. The lab sample is taken out of the bulk. Loss/gain = output solids - input solids.
 * Litres use the preparation chart's batch SG, so the litres planned are the litres that reach stock (curd: 971.1 L x 1.0297 =
 * 999.9 KG stays 971.1 L); without it the SG is worked out from the output fat and SNF.
 */
export function batchTotals(lines: ActualLine[], outFatPct: number, outSnfPct: number, sampleL: number, s: ChartSettings = DEFAULT_CHART_SETTINGS, batchSg?: number | null): BatchTotals {
  const inKg = lines.reduce((a, l) => a + l.kg, 0);
  const inFat = lines.reduce((a, l) => a + l.kg_fat, 0);
  const inSnf = lines.reduce((a, l) => a + l.kg_snf, 0);
  const sg = batchSg && batchSg > 0 ? batchSg : specificGravity(outFatPct, outSnfPct, s);
  const outKgFat = (inKg * outFatPct) / 100;
  const outKgSnf = (inKg * outSnfPct) / 100;
  const sampleKg = Math.max(0, sampleL) * sg;
  const f = inKg > 0 ? sampleKg / inKg : 0;
  return {
    in_kg: inKg, in_kg_fat: inFat, in_kg_snf: inSnf,
    out_kg: inKg, out_l: sg > 0 ? inKg / sg : 0, out_fat_pct: outFatPct, out_snf_pct: outSnfPct, out_kg_fat: outKgFat, out_kg_snf: outKgSnf, out_sg: sg,
    sample_kg: sampleKg, sample_kg_fat: outKgFat * f, sample_kg_snf: outKgSnf * f,
    loss_fat: outKgFat - inFat, loss_snf: outKgSnf - inSnf,
    loss_fat_pct: inFat ? ((outKgFat - inFat) / inFat) * 100 : 0, loss_snf_pct: inSnf ? ((outKgSnf - inSnf) / inSnf) * 100 : 0,
  };
}

export interface LedgerRow { product_id: number; movement_type: string; qty_kg: number; kg_fat: number; kg_snf: number; qty_l: number | null; note?: string }
export interface OldLine { product_id: number; type_code: 'PRODUCTION_OUT' | 'PRODUCTION_IN' | 'LAB_SAMPLE'; qty: number; reference: string; remark: string }

/** Stock rows of a confirmed batch: ingredients out, bulk product in, lab sample out of the bulk. */
export function postingRows(
  batchNo: string, productId: number,
  inputs: Array<{ product_id: number; unit: string; kg: number; l: number; kg_fat: number; kg_snf: number }>,
  t: BatchTotals,
): { ledger: LedgerRow[]; old_lines: OldLine[] } {
  const ledger: LedgerRow[] = inputs.filter((i) => i.kg > 0).map((i) => ({
    product_id: i.product_id, movement_type: 'ISSUE_TO_PRODUCTION', qty_kg: -i.kg, kg_fat: -i.kg_fat, kg_snf: -i.kg_snf, qty_l: -i.l, note: batchNo,
  }));
  ledger.push({ product_id: productId, movement_type: 'PRODUCTION_OUTPUT', qty_kg: t.out_kg, kg_fat: t.out_kg_fat, kg_snf: t.out_kg_snf, qty_l: t.out_l, note: batchNo });
  if (t.sample_kg > 0) {
    ledger.push({ product_id: productId, movement_type: 'LAB_SAMPLE', qty_kg: -t.sample_kg, kg_fat: -t.sample_kg_fat, kg_snf: -t.sample_kg_snf, qty_l: -(t.sample_kg / t.out_sg), note: batchNo });
  }
  // The quantity-only product ledgers (Daily Statement) follow in their own unit
  const old_lines: OldLine[] = inputs.filter((i) => i.kg > 0).map((i) => ({
    product_id: i.product_id, type_code: 'PRODUCTION_OUT' as const, qty: round3(i.unit.toLowerCase() === 'l' ? i.l : i.kg), reference: batchNo, remark: 'Used in production',
  }));
  old_lines.push({ product_id: productId, type_code: 'PRODUCTION_IN', qty: round3(t.out_l), reference: batchNo, remark: 'Production output' });
  if (t.sample_kg > 0) old_lines.push({ product_id: productId, type_code: 'LAB_SAMPLE', qty: round3(t.sample_kg / t.out_sg), reference: batchNo, remark: 'Lab sample' });
  return { ledger, old_lines };
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Stock entry typed by the user (opening, receipt, adjustment): litres go through the SG formula, kg are taken as typed. */
export function stockEntry(
  uom: 'L' | 'kg', qty: number, fat_pct: number, snf_pct: number, direction: 'in' | 'out', s: ChartSettings = DEFAULT_CHART_SETTINGS,
): LedgerRow & { product_id: number } {
  const l = actualLine({ qty_uom: uom, qty, fat_pct, snf_pct, sg_mode: 'formula', snf_mode: 'entered' }, s);
  const sign = direction === 'out' ? -1 : 1;
  return { product_id: 0, movement_type: '', qty_kg: sign * l.kg, kg_fat: sign * l.kg_fat, kg_snf: sign * l.kg_snf, qty_l: sign * l.l };
}
