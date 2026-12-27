/**
 * Two of the plant's day sheets as plain tables: the preparation charts (STD CALCULATION) and the SEPARATION ACT.
 * Every table is worked from the saved charts and separations, so nothing is typed a second time. Pure functions.
 */
import { redFont } from './excelRed';
import ExcelJS from 'exceljs';
import { ddmmyyyy, r3 } from './common';

export type Cell = string | number | null;
export interface Block { title: string; heads: string[]; rows: Array<{ cells: Cell[]; bold?: boolean }> }
export interface DayBlocks { date: string; union_name: string; title: string; blocks: Block[] }

export interface ChartSheetLine { name: string; code: string; l: number | null; sg: number | null; fat: number; snf: number; kg: number; kg_fat: number; kg_snf: number }
export interface ChartSheet { chart_no: string; product: string; status: string; batch_l: number; batch_sg: number; target_fat: number; target_snf: number; allowance: number; lines: ChartSheetLine[] }

export const PREP_HEADS = ['Qty (Lit)', 'Sp.gr', 'Variant', 'Qty (Kg)', 'Fat %', 'SNF %', 'Kg Fat', 'Kg SNF'];
const total = <T>(rows: T[], of: (x: T) => number) => rows.reduce((a, x) => a + of(x), 0);
const pct = (part: number, kg: number) => (kg ? r3((part / kg) * 100) : 0);

/** One table per chart (ingredients, result, target x allowance, difference) and the day's ingredient totals. */
export function prepBlocks(charts: ChartSheet[]): Block[] {
  const blocks = charts.map((c): Block => {
    const kg = total(c.lines, (l) => l.kg), kgFat = total(c.lines, (l) => l.kg_fat), kgSnf = total(c.lines, (l) => l.kg_snf);
    const targetKg = c.batch_l * c.batch_sg;
    const refFat = (targetKg * c.target_fat * c.allowance) / 10000, refSnf = (targetKg * c.target_snf * c.allowance) / 10000;
    return {
      title: `${c.product.toUpperCase()} PREPARATION CHART (${c.chart_no}, ${c.status.replace(/_/g, ' ')})`,
      heads: PREP_HEADS,
      rows: [
        ...c.lines.map((l) => ({ cells: [l.l === null ? null : r3(l.l), l.sg, l.name, r3(l.kg), l.fat, r3(l.snf), r3(l.kg_fat), r3(l.kg_snf)] as Cell[] })),
        { cells: [r3(c.batch_l), c.batch_sg, c.product, r3(kg), pct(kgFat, kg), pct(kgSnf, kg), r3(kgFat), r3(kgSnf)], bold: true },
        { cells: [null, null, `TARGET x ${c.allowance}%`, r3(targetKg), c.target_fat, c.target_snf, r3(refFat), r3(refSnf)] },
        { cells: [null, null, 'DIFF', null, null, null, r3(kgFat - refFat), r3(kgSnf - refSnf)], bold: true },
      ],
    };
  });
  if (!charts.length) return blocks;
  // FOR BATCH: how much of each ingredient the day's charts need (powder in kg, everything else in litres)
  const need = new Map<string, { l: number; kg: number }>();
  for (const line of charts.flatMap((c) => c.lines)) {
    const x = need.get(line.name) ?? { l: 0, kg: 0 };
    need.set(line.name, { l: x.l + (line.l ?? 0), kg: x.kg + line.kg });
  }
  const rows = [...need].filter(([, x]) => x.kg).map(([name, x]) => ({ cells: [name, x.l ? r3(x.l) : null, r3(x.kg)] as Cell[] }));
  blocks.push({ title: `FOR BATCH (total batch ${r3(total(charts, (c) => c.batch_l))} L)`, heads: ['Ingredient', 'Qty (Lit)', 'Qty (Kg)'], rows });
  return blocks;
}

/** Figures the SEPARATION ACT sheet fixes: fat loss on the cream fat, cream SNF divisor, density of whole milk. */
export const SEP_ACT = { fat_loss_pct: 0.25, cream_snf_div: 11, density: 1.0275 };

export interface SepSheet {
  no: string; status: string; milk_l: number; milk_fat: number; milk_snf: number; skim_l: number;
  cream: Array<{ l: number; fat: number }>;
}

export function sepActBlocks(seps: SepSheet[], sgOf: (fat: number, snf: number) => number): Block[] {
  return seps.map((s): Block => {
    const lots = s.cream.map((c) => {
      const snf = (100 - c.fat) / SEP_ACT.cream_snf_div, sg = sgOf(c.fat, snf);
      return { ...c, snf, sg, kg_fat: (c.l * c.fat * sg) / 100, kg_snf: (c.l * snf * sg) / 100 };
    });
    const creamL = total(lots, (c) => c.l), fat = total(lots, (c) => c.kg_fat), loss = (fat * SEP_ACT.fat_loss_pct) / 100;
    const milkSg = sgOf(s.milk_fat, s.milk_snf);
    const approx = s.milk_fat ? Math.round((fat / s.milk_fat / milkSg) * 100) : 0;
    const actual = s.milk_fat ? ((fat + loss) / s.milk_fat / SEP_ACT.density) * 100 : 0;
    const row = (label: string, ...values: Cell[]) => ({ cells: [label, ...lots.map(() => null as Cell)].map((v, n) => (n === 0 ? v : values[n - 1] ?? null)) });
    const each = (label: string, of: (c: (typeof lots)[number]) => number) => row(label, ...lots.map((c) => r3(of(c))));
    const one = (label: string, value: Cell, bold = false) => ({ ...row(label, value), bold });
    return {
      title: `SEPARATION ACT (${s.no}, ${s.status})`,
      heads: ['Particulars', ...lots.map((_, n) => (lots.length > 1 ? `Cream ${n + 1}` : 'Value'))],
      rows: [
        each('Cream Qty (Lit)', (c) => c.l), each('Cream Fat %', (c) => c.fat), each('Cream SNF %', (c) => c.snf), each('Sp. Gr', (c) => c.sg),
        each('Kg Fat', (c) => c.kg_fat), each('Kg SNF', (c) => c.kg_snf),
        one('Total Fat (Kg)', r3(fat), true),
        one(`Fat loss (Kg) ${SEP_ACT.fat_loss_pct}%`, r3(loss)),
        one('Whole Milk Fat %', s.milk_fat), one('Whole Milk SNF %', s.milk_snf),
        one('Approx Milk (Lit)', approx), one('Approx Skim Milk (Lit)', approx ? r3(approx - creamL) : 0),
        one('Total Fat with loss (Kg)', r3(fat + loss), true),
        one('Actual Whole Milk (Lit)', r3(actual), true), one('SSM (Lit)', actual ? r3(actual - creamL) : 0, true),
        one('Whole Milk entered (Lit)', s.milk_l), one('SSM entered (Lit)', s.skim_l),
        one('Difference: entered - actual (Lit)', r3(s.milk_l - actual)),
      ],
    };
  });
}

export async function buildBlockWorkbook(day: DayBlocks, sheet: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet, { pageSetup: { orientation: 'portrait', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const thin = { style: 'thin' as const };
  const width = Math.max(2, ...day.blocks.map((b) => b.heads.length));
  const title = (text: string) => {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, width);
    row.font = { bold: true, size: 12 };
    row.alignment = { horizontal: 'center' };
  };
  title(day.union_name);
  title(`${day.title} - ${ddmmyyyy(day.date)}`);
  for (const b of day.blocks) {
    ws.addRow([]);
    title(b.title);
    for (const x of [{ cells: b.heads as Cell[], bold: true }, ...b.rows]) {
      const row = ws.addRow(x.cells);
      b.heads.forEach((_, c) => {
        const cell = row.getCell(c + 1);
        cell.border = { top: thin, bottom: thin, left: thin, right: thin };
        cell.font = { bold: x.bold === true };
        if (c > 0 && String(x.cells[0]).startsWith('Fat loss')) redFont(cell);
      });
    }
  }
  for (let c = 1; c <= width; c += 1) ws.getColumn(c).width = 18;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
