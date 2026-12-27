/**
 * Daily milk solid balance (the plant's TS sheet). Arrivals are the opening stock and what came in from outside;
 * disposals are what left and the closing stock. Separation, batches and physical adjustments are not lines of their
 * own: their effect is the loss or gain, which is disposals side less arrivals side. Pure functions.
 */
import { isShort, redFont } from './excelRed';
import ExcelJS from 'exceljs';
import { ddmmyyyy, r2, r3 } from './common';
import type { DailyRow, Qty } from './mfgClose';
import { STOCK_ENTRY_TYPES } from './stockEntryTypes';

export interface BalanceProduct { id: number; name: string; kind: string }
export interface BalanceLine { section: string; label: string; l: number; kg: number; fat_pct: number; snf_pct: number; sg: number | null; kg_fat: number; kg_snf: number }
export interface SolidBalance {
  arrivals: BalanceLine[]; disposals: BalanceLine[];
  arrival_total: BalanceLine; disposal_total: BalanceLine;
  loss_fat: number; loss_snf: number; loss_fat_pct: number; loss_snf_pct: number; norm_pct: number;
}

/** Movements that stay inside the dairy (or correct the count): they only show up in the loss or gain. */
const INTERNAL = new Set(['SEPARATION_MILK_OUT', 'SEPARATION_OUTPUT', 'ISSUE_TO_PRODUCTION', 'PRODUCTION_OUTPUT', 'PHYSICAL_ADJUSTMENT', 'PACKING_OUTPUT', 'CONSUMABLE_USED', 'CONVERSION_OUT', 'CONVERSION_IN']);

function line(section: string, label: string, q: { l: number; kg: number; fat: number; snf: number }): BalanceLine {
  return {
    section, label, l: r3(q.l), kg: r3(q.kg), kg_fat: r3(q.fat), kg_snf: r3(q.snf),
    fat_pct: q.kg ? r3((q.fat / q.kg) * 100) : 0, snf_pct: q.kg ? r3((q.snf / q.kg) * 100) : 0,
    sg: q.l ? Math.round((q.kg / q.l) * 10000) / 10000 : null,
  };
}
const total = (label: string, lines: BalanceLine[]) => line('', label, lines.reduce((a, x) => ({ l: a.l + x.l, kg: a.kg + x.kg, fat: a.fat + x.kg_fat, snf: a.snf + x.kg_snf }), { l: 0, kg: 0, fat: 0, snf: 0 }));
const any = (q: Qty) => Math.abs(q.kg) > 0.0005 || Math.abs(q.l) > 0.0005;
const negate = (q: Qty): Qty => ({ kg: -q.kg, fat: -q.fat, snf: -q.snf, l: -q.l, nos: -q.nos });

export function solidBalance(daily: DailyRow[], products: BalanceProduct[], normPct: number): SolidBalance {
  const opening: BalanceLine[] = []; const receipts: BalanceLine[] = [];
  const despatch: BalanceLine[] = []; const sales: BalanceLine[] = []; const others: BalanceLine[] = []; const closing: BalanceLine[] = [];
  for (const p of products) {
    // packed pouches and consumables are left out: their milk has already left at packing
    if (p.kind === 'finished' || p.kind === 'consumable') continue;
    const d = daily.find((x) => x.product_id === p.id);
    if (!d) continue;
    // an opening typed on this very day is part of the opening stock
    const typed = d.moves.OPENING;
    const ob = typed ? { kg: d.opening.kg + typed.kg, fat: d.opening.fat + typed.fat, snf: d.opening.snf + typed.snf, l: d.opening.l + typed.l, nos: 0 } : d.opening;
    if (any(ob)) opening.push(line('Opening stock', p.name, ob));
    if (any(d.closing)) closing.push(line('Closing stock', p.name, d.closing));
    for (const [type, q] of Object.entries(d.moves)) {
      if (type === 'OPENING' || INTERNAL.has(type) || !any(q)) continue;
      const entry = STOCK_ENTRY_TYPES[type];
      if (type === 'BMC_RECEIPT') receipts.push(line('Receipts', 'BMC milk', q));
      else if (type === 'RECEIPT') receipts.push(line('Receipts', p.name, q));
      else if (entry?.group === 'return') receipts.push(line('Receipts', `${entry.label} (${p.name})`, q));
      else if (type === 'PACKING_MILK_OUT') sales.push(line('Sachet filling / local sales', p.name, negate(q)));
      else if (entry?.group === 'despatch') despatch.push(line('Despatch / sale', `${entry.label} (${p.name})`, negate(q)));
      else if (type === 'DAIRY_TRANSFER') despatch.push(line('Despatch / sale', `Other dairy (${p.name})`, negate(q)));
      else if (type === 'DISPATCH') despatch.push(line('Despatch / sale', p.name, negate(q)));
      else others.push(line('Other disposal', `${entry?.label ?? (type === 'LAB_SAMPLE' ? 'Lab sample' : type.replace(/_/g, ' ').toLowerCase())} (${p.name})`, negate(q)));
    }
  }
  const arrivals = [...opening, ...receipts];
  const disposals = [...despatch, ...sales, ...others, ...closing];
  const a = total('G. TOTAL', arrivals); const b = total('G. TOTAL', disposals);
  const lossFat = r3(b.kg_fat - a.kg_fat); const lossSnf = r3(b.kg_snf - a.kg_snf);
  return {
    arrivals, disposals, arrival_total: a, disposal_total: b,
    loss_fat: lossFat, loss_snf: lossSnf,
    loss_fat_pct: a.kg_fat ? r2((lossFat / a.kg_fat) * 100) : 0, loss_snf_pct: a.kg_snf ? r2((lossSnf / a.kg_snf) * 100) : 0,
    norm_pct: normPct,
  };
}

const HEADS = ['Lit', 'KG', 'Fat %', 'SNF %', 'Sp. Gr', 'Kg Fat', 'Kg SNF'];
const cells = (x: BalanceLine | undefined, label = x?.label ?? '') => (x ? [label, x.l, x.kg, x.fat_pct, x.snf_pct, x.sg, x.kg_fat, x.kg_snf] : [label, null, null, null, null, null, null, null]);

/** The two sides of the sheet next to each other, a heading row before each section. */
function side(lines: BalanceLine[]): Array<Array<string | number | null>> {
  const out: Array<Array<string | number | null>> = [];
  let section = '';
  for (const x of lines) {
    if (x.section !== section) { section = x.section; out.push(cells(undefined, section.toUpperCase())); }
    out.push(cells(x));
  }
  return out;
}

export async function buildSolidBalanceWorkbook(r: SolidBalance, date: string, unitName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('TS', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const thin = { style: 'thin' as const };
  const box = (row: ExcelJS.Row) => row.eachCell({ includeEmpty: true }, (c) => { c.border = { top: thin, bottom: thin, left: thin, right: thin }; });
  ws.addRow([unitName]).font = { bold: true, size: 13 };
  ws.addRow([`DAILY MILK SOLID BALANCE - ${ddmmyyyy(date)}`]).font = { bold: true };
  const head = ws.addRow(['Arrival', ...HEADS, 'Disposal', ...HEADS]);
  head.font = { bold: true }; box(head);
  const left = side(r.arrivals); const right = side(r.disposals);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) box(ws.addRow([...(left[i] ?? cells(undefined)), ...(right[i] ?? cells(undefined))]));
  const t = ws.addRow([...cells(r.arrival_total), ...cells(r.disposal_total)]);
  t.font = { bold: true }; box(t);
  const foot = (label: string, fat: number, snf: number) => { const row = ws.addRow([...Array(8).fill(null), label, null, null, null, null, null, fat, snf]); row.font = { bold: true }; box(row); return row; };
  for (const row of [foot('LOSS / GAIN (kg)', r.loss_fat, r.loss_snf), foot('LOSS / GAIN %', r.loss_fat_pct, r.loss_snf_pct)]) {
    for (const c of [15, 16]) if (isShort(row.getCell(c).value)) redFont(row.getCell(c));
  }
  foot('CMPDD LOSS NORM %', r.norm_pct, r.norm_pct);
  [30, 11, 11, 8, 8, 8, 10, 10, 34, 11, 11, 8, 8, 8, 10, 10].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
