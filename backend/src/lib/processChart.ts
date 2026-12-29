/**
 * Process chart: one product split into other products by a template (Whole Milk -> Skim Milk + Cream, Cream -> Butter +
 * Butter Milk, any other). Pure: no database.
 *
 * A typed product can be entered in several lots (the same product more than once in `entered`); the chart adds them up.
 *
 * The input is weighed from its quantity and SG (from fat and SNF). Each "typed" output is entered (quantity, fat %,
 * SNF %). The one "balancing" output is what is left: its kg, fat kg and SNF kg are the input less the typed outputs, so
 * the three always balance unless its fat / SNF % are entered as measured values, in which case the difference is the
 * loss of the process and the chart says Adjust when it is more than the tolerance norm.
 */
import { r3 } from './common';
import { creamSnf, specificGravity } from './prepChart';
import type { ChartSettings } from './prepChart';

export type ProcUom = 'L' | 'kg';
export interface ProcOutputDef { product_id: number; role: 'typed' | 'balancing'; qty_uom: ProcUom; snf_mode: 'entered' | 'formula' }
export interface ProcInput { qty: number; uom: ProcUom; fat_pct: number; snf_pct: number }
export interface ProcLineIn { product_id: number; qty: number; fat_pct: number | null; snf_pct: number | null }
export interface ProcLot { qty_l: number | null; qty_kg: number; fat_pct: number; snf_pct: number; sg: number; kg_fat: number; kg_snf: number }
export interface ProcLine {
  product_id: number; role: 'typed' | 'balancing'; uom: ProcUom; qty_l: number | null; qty_kg: number;
  fat_pct: number; snf_pct: number; sg: number; kg_fat: number; kg_snf: number;
  /** balancing line only: true when its fat / SNF are what is left of the input (nothing measured was entered) */
  from_balance: boolean;
  /** a typed product can be obtained in several lots (Cream 1, 2, 3): the line is their total */
  lots: ProcLot[];
}
export interface ProcResult {
  in_l: number | null; in_kg: number; in_sg: number; in_kg_fat: number; in_kg_snf: number;
  lines: ProcLine[]; out_kg: number; out_kg_fat: number; out_kg_snf: number;
  /** input less outputs: the loss of the process (0 when the balancing line takes what is left) */
  loss_kg: number; loss_kg_fat: number; loss_kg_snf: number;
  status: 'OK' | 'Adjust'; errors: string[];
}

const given = (v: number | null | undefined) => v != null && Number.isFinite(Number(v)) && String(v) !== '';

export function procCalc(input: ProcInput, defs: ProcOutputDef[], entered: ProcLineIn[], s: ChartSettings, tolerancePct: number): ProcResult {
  const errors: string[] = [];
  const sgOf = (fat: number, snf: number) => specificGravity(fat, snf, s);
  const inSg = sgOf(input.fat_pct, input.snf_pct);
  const inKg = input.uom === 'L' ? input.qty * inSg : input.qty;
  const inL = input.uom === 'L' ? input.qty : null;
  const inFat = (inKg * input.fat_pct) / 100; const inSnf = (inKg * input.snf_pct) / 100;
  if (!(input.qty > 0)) errors.push('Enter the quantity used.');
  if (input.fat_pct < 0 || input.fat_pct > 100 || input.snf_pct < 0 || input.snf_pct > 100) errors.push('Fat and SNF must be between 0 and 100.');
  if (defs.filter((d) => d.role === 'balancing').length !== 1) errors.push('The template needs exactly one balancing product.');

  const lines: ProcLine[] = [];
  let tKg = 0; let tFat = 0; let tSnf = 0; let tL = 0; let allLitres = true;
  for (const d of defs) {
    if (d.role !== 'typed') continue;
    const es = entered.filter((x) => Number(x.product_id) === d.product_id);
    const lots: ProcLot[] = [];
    let lKg = 0; let lFat = 0; let lSnf = 0; let lL = 0; let litres = d.qty_uom === 'L';
    if (!es.some((e) => Number(e.qty) > 0)) errors.push('Enter the quantity of every product obtained.');
    for (const e of es.filter((x) => Number(x.qty) > 0)) {
      const qty = Number(e.qty);
      const fat = given(e.fat_pct) ? Number(e.fat_pct) : 0;
      const snf = d.snf_mode === 'formula' ? creamSnf(fat, s) : (given(e.snf_pct) ? Number(e.snf_pct) : 0);
      if (fat < 0 || fat > 100 || snf < 0 || snf > 100) errors.push('Fat and SNF must be between 0 and 100.');
      const sg = sgOf(fat, snf);
      const kg = r3(d.qty_uom === 'L' ? qty * sg : qty);
      const kgFat = r3((kg * fat) / 100); const kgSnf = r3((kg * snf) / 100);
      lots.push({ qty_l: d.qty_uom === 'L' ? qty : null, qty_kg: kg, fat_pct: fat, snf_pct: snf, sg, kg_fat: kgFat, kg_snf: kgSnf });
      lKg += kg; lFat += kgFat; lSnf += kgSnf; if (d.qty_uom === 'L') lL += qty;
    }
    if (!litres) allLitres = false; else tL += lL;
    tKg += lKg; tFat += lFat; tSnf += lSnf;
    const kgT = r3(lKg);
    lines.push({
      product_id: d.product_id, role: 'typed', uom: d.qty_uom, qty_l: litres ? r3(lL) : null, qty_kg: kgT, fat_pct: kgT > 0 ? (lFat / lKg) * 100 : 0, snf_pct: kgT > 0 ? (lSnf / lKg) * 100 : 0,
      sg: litres && lL > 0 ? lKg / lL : (lots[0]?.sg ?? 1), kg_fat: r3(lFat), kg_snf: r3(lSnf), from_balance: false, lots,
    });
    litres = false;
  }

  const bd = defs.find((d) => d.role === 'balancing');
  let lossKg = 0; let lossFat = 0; let lossSnf = 0; let adjust = false;
  if (bd) {
    const e = entered.find((x) => Number(x.product_id) === bd.product_id);
    const restKg = r3(r3(inKg) - r3(tKg));
    const restFat = r3(r3(inFat) - r3(tFat)); const restSnf = r3(r3(inSnf) - r3(tSnf));
    if (!(restKg > 0) && input.qty > 0) errors.push('The products obtained are as much as the quantity used. Check the quantities.');
    if (restFat < -0.0005) errors.push('The products obtained have more fat than the quantity used. Check the fat %.');
    if (restSnf < -0.0005) errors.push('The products obtained have more SNF than the quantity used. Check the SNF %.');
    const measured = !!e && given(e.fat_pct) && given(e.snf_pct);
    const kg = restKg;
    let kgFat = restFat; let kgSnf = restSnf;
    if (measured) { kgFat = r3((kg * Number(e!.fat_pct)) / 100); kgSnf = r3((kg * Number(e!.snf_pct)) / 100); }
    const fatPct = kg > 0 ? (kgFat / kg) * 100 : 0; const snfPct = kg > 0 ? (kgSnf / kg) * 100 : 0;
    const sg = sgOf(fatPct, snfPct);
    // litres: the quantity used less the litres obtained when all are in litres (as the separation act), else from kg and SG
    const l = bd.qty_uom === 'L' ? (inL != null && allLitres ? r3(inL - tL) : (sg > 0 ? r3(kg / sg) : 0)) : null;
    lines.push({ product_id: bd.product_id, role: 'balancing', uom: bd.qty_uom, qty_l: l, qty_kg: kg, fat_pct: fatPct, snf_pct: snfPct, sg, kg_fat: kgFat, kg_snf: kgSnf, from_balance: !measured, lots: [] });
    lossKg = r3(r3(inKg) - r3(tKg) - kg); lossFat = r3(r3(inFat) - r3(tFat) - kgFat); lossSnf = r3(r3(inSnf) - r3(tSnf) - kgSnf);
    if (measured && (Math.abs(lossFat) > (inFat * tolerancePct) / 100 + 0.0005 || Math.abs(lossSnf) > (inSnf * tolerancePct) / 100 + 0.0005)) adjust = true;
  }
  const order = new Map(defs.map((d, n) => [d.product_id, n]));
  lines.sort((a, b) => (order.get(a.product_id) ?? 0) - (order.get(b.product_id) ?? 0));
  return {
    in_l: inL, in_kg: r3(inKg), in_sg: inSg, in_kg_fat: r3(inFat), in_kg_snf: r3(inSnf), lines,
    out_kg: r3(lines.reduce((a, l) => a + l.qty_kg, 0)), out_kg_fat: r3(lines.reduce((a, l) => a + l.kg_fat, 0)), out_kg_snf: r3(lines.reduce((a, l) => a + l.kg_snf, 0)),
    loss_kg: lossKg, loss_kg_fat: lossFat, loss_kg_snf: lossSnf, status: errors.length === 0 && !adjust ? 'OK' : 'Adjust', errors: [...new Set(errors)],
  };
}

export interface ProcLedgerRow { product_id: number; movement_type: string; qty_kg: number; kg_fat: number; kg_snf: number; qty_l: number | null; qty_nos: number; note: string }

/**
 * The source product out, each product obtained in. A whole milk separation uses the movement types the STG / STMT sheets
 * already read (SEPARATION_MILK_OUT / SEPARATION_OUTPUT); any other process uses PROCESS_ISSUE / PROCESS_OUTPUT.
 */
export function procRows(no: string, sourceId: number, sourceCode: string, r: ProcResult): ProcLedgerRow[] {
  const sep = sourceCode === 'WHOLE_MILK';
  return [
    { product_id: sourceId, movement_type: sep ? 'SEPARATION_MILK_OUT' : 'PROCESS_ISSUE', qty_kg: -r.in_kg, kg_fat: -r.in_kg_fat, kg_snf: -r.in_kg_snf, qty_l: r.in_l == null ? null : -r.in_l, qty_nos: 0, note: no },
    ...r.lines.map((l) => ({ product_id: l.product_id, movement_type: sep ? 'SEPARATION_OUTPUT' : 'PROCESS_OUTPUT', qty_kg: l.qty_kg, kg_fat: l.kg_fat, kg_snf: l.kg_snf, qty_l: l.qty_l, qty_nos: 0, note: no })),
  ];
}

/** A whole milk process chart in the shape of a separation (for the SEPARATION ACT sheet and the audit abstract); null for any other chart. */
export interface SeparationView {
  milk_l: number; milk_fat_pct: number; milk_snf_pct: number; milk_kg_fat: number; milk_kg_snf: number;
  cream_l: number; cream_lots: Array<{ l: number; fat: number }>; cream_kg_fat: number; cream_kg_snf: number; skim_l: number; skim_kg_fat: number; skim_kg_snf: number;
}
export function separationView(input: ProcInput, r: ProcResult, codeOf: (productId: number) => string | undefined, sourceCode: string | undefined): SeparationView | null {
  if (sourceCode !== 'WHOLE_MILK' || input.uom !== 'L') return null;
  const cream = r.lines.find((l) => codeOf(l.product_id) === 'CREAM'); const skim = r.lines.find((l) => codeOf(l.product_id) === 'SKIM_MILK');
  if (!cream || !skim) return null;
  return {
    milk_l: input.qty, milk_fat_pct: input.fat_pct, milk_snf_pct: input.snf_pct, milk_kg_fat: r.in_kg_fat, milk_kg_snf: r.in_kg_snf,
    cream_l: cream.qty_l ?? 0, cream_lots: cream.lots.map((l) => ({ l: l.qty_l ?? 0, fat: l.fat_pct })), cream_kg_fat: cream.kg_fat, cream_kg_snf: cream.kg_snf, skim_l: skim.qty_l ?? 0, skim_kg_fat: skim.kg_fat, skim_kg_snf: skim.kg_snf,
  };
}
