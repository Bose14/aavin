/**
 * Milk Total Solids Summary (the union's sheet): opening stock and receipts against sales, disposals and closing stock.
 * Every total is matched by line name, never by row position, so a month adds each despatch to its own destination.
 */
import { isShort, redFont } from './excelRed';
import ExcelJS from 'exceljs';
import { ddmmyyyy, r3 } from './common';

export interface Amount { l: number; kg: number; fat: number; snf: number }
export interface Line extends Amount { label: string }
/** A stock line that is opened and closed each day. `kgOnly` lines are weighed, not measured in litres. */
export interface StockLine {
  key: string; label: string; code: string; kgOnly?: boolean; sg?: number; optional?: boolean;
  fat: [number, number]; snf: [number, number]; std?: [number, number];
}
export const STOCK_LINES: StockLine[] = [
  { key: 'WM', label: 'Whole Milk (WM)', code: 'WHOLE_MILK', fat: [3, 9], snf: [7, 10] },
  { key: 'WM2', label: 'Whole Milk (WM) - Line 2', code: 'MILK_2', fat: [3, 9], snf: [7, 10] },
  { key: 'WM3', label: 'Whole Milk (WM) - Line 3', code: 'MILK_3', optional: true, fat: [3, 9], snf: [7, 10] },
  { key: 'SSM', label: 'Skimmed Milk (SSM)', code: 'SKIM_MILK', fat: [0, 1], snf: [7.5, 10] },
  { key: 'CREAM', label: 'Cream', code: 'CREAM', fat: [20, 80], snf: [2, 8] },
  { key: 'DLT', label: 'Delite Milk (DLT)', code: 'DELITE', fat: [1, 8], snf: [7.5, 10], std: [3.5, 8.5] },
  { key: 'FCM', label: 'Full Cream Milk (FC)', code: 'FCM', fat: [1, 8], snf: [7.5, 10], std: [6, 9] },
  { key: 'STD', label: 'Standardized Milk (STD)', code: 'STD', fat: [1, 8], snf: [7.5, 10], std: [4.5, 8.5] },
  { key: 'SMP', label: 'Skimmed Milk Powder (SMP)', code: 'SMP', kgOnly: true, fat: [0, 2], snf: [90, 99], std: [0.65, 96.15] },
  { key: 'BUTTER', label: 'Butter', code: 'BUTTER', kgOnly: true, fat: [75, 90], snf: [0, 3], std: [80, 1.5] },
  { key: 'RINSE', label: 'Rinse Milk', code: 'RINSE_MILK', sg: 1.01, fat: [0, 9], snf: [0, 12] },
];

export const specificGravity = (fat: number, snf: number) => (fat > 0 || snf > 0 ? 1 + (snf - 0.2 * fat - 0.36) / 250 : 0);

/** A closing stock as typed (quantity, fat %, SNF %), worked out as the sheet does. */
export function measured(line: StockLine, qty: number, fat: number, snf: number): Amount {
  const kg = line.kgOnly ? qty : qty * (line.sg ?? specificGravity(fat, snf));
  return { l: line.kgOnly ? 0 : qty, kg, fat: (kg * fat) / 100, snf: (kg * snf) / 100 };
}

export interface SolidsInput {
  /** by stock line key */
  opening: Record<string, Amount>;
  /** null when the closing stock has not been entered: then there is no gain or loss to show */
  closing: Record<string, Amount> | null;
  receipts: Line[];
  despatch: Line[];
  sales: Line[];
  curd: Line[];
  others: Line[];
}

export interface Row { label: string; kind: 'head' | 'line' | 'total' | 'grand'; l: number | null; kg: number | null; fat_pct: number | null; snf_pct: number | null; sg: number | null; kg_fat: number | null; kg_snf: number | null }
export interface Solids {
  inflow: Row[]; outflow: Row[];
  summary: { inflow: Amount; outflow: Amount | null; variance: Amount | null; fat_pct: number | null; snf_pct: number | null };
}

export const sum = (items: Amount[]): Amount => items.reduce((a, x) => ({ l: a.l + x.l, kg: a.kg + x.kg, fat: a.fat + x.fat, snf: a.snf + x.snf }), { l: 0, kg: 0, fat: 0, snf: 0 });

/** Lines of one name added together, in the order first seen. */
export function merge(lines: Line[]): Line[] {
  const by = new Map<string, Line>();
  for (const x of lines) by.set(x.label, { label: x.label, ...sum([by.get(x.label) ?? { l: 0, kg: 0, fat: 0, snf: 0 }, x]) });
  return [...by.values()];
}

/** The lines the sheet always prints, even when nothing moved, followed by whatever else there was. */
function fixed(names: string[], lines: Line[]): Line[] {
  const merged = merge(lines);
  const none = { l: 0, kg: 0, fat: 0, snf: 0 };
  return [
    ...names.map((label) => merged.find((x) => x.label === label) ?? { label, ...none }),
    ...merged.filter((x) => !names.includes(x.label)),
  ];
}

const row = (label: string, a: Amount, kind: Row['kind'] = 'line'): Row => {
  const fat = a.kg ? (a.fat / a.kg) * 100 : 0;
  const snf = a.kg ? (a.snf / a.kg) * 100 : 0;
  return {
    label, kind, l: r3(a.l), kg: r3(a.kg), fat_pct: r3(fat), snf_pct: r3(snf),
    sg: kind === 'line' && a.kg ? (a.l ? Math.round((a.kg / a.l) * 10000) / 10000 : 1) : null, kg_fat: r3(a.fat), kg_snf: r3(a.snf),
  };
};
const head = (label: string): Row => ({ label, kind: 'head', l: null, kg: null, fat_pct: null, snf_pct: null, sg: null, kg_fat: null, kg_snf: null });
const block = (lines: Line[], total: string): Row[] => [...lines.map((x) => row(x.label, x)), row(total, sum(lines), 'total')];

const stockRows = (stock: Record<string, Amount>, prefix: string): Line[] => STOCK_LINES
  .filter((s) => !s.optional || Math.abs(stock[s.key]?.kg ?? 0) > 0)
  .map((s) => ({ label: `${prefix}${s.label}`, ...(stock[s.key] ?? { l: 0, kg: 0, fat: 0, snf: 0 }) }));

export function buildSolids(i: SolidsInput): Solids {
  const ob = stockRows(i.opening, '');
  const receipts = fixed(['Receipts from BMCs', 'Receipts - Butter', 'Receipts - Skimmed Milk Powder (SMP)', 'Receipts - Other Union Milk', 'Receipts - Water Flush', 'Receipts - Water for Recon'], i.receipts);
  const despatch = merge(i.despatch).sort((a, b) => a.label.localeCompare(b.label));
  const sales = fixed(['Local Sales - Delite Milk (DLT)', 'Local Sales - Full Cream Milk (FC)', 'Local Sales - Standardized Milk (STD)'], i.sales);
  const curd = [...fixed(['Curd', 'CUP Curd', 'Butter Milk', 'Khoa'], i.curd), ...merge(i.others)];
  const cb = i.closing ? stockRows(i.closing, 'Closing Balance - ') : null;

  const inflow = sum([...ob, ...receipts]);
  const outflow = cb ? sum([...despatch, ...sales, ...curd, ...cb]) : null;
  const variance = outflow ? { l: r3(outflow.l - inflow.l), kg: r3(outflow.kg - inflow.kg), fat: r3(outflow.fat - inflow.fat), snf: r3(outflow.snf - inflow.snf) } : null;

  return {
    inflow: [
      head('OPENING BALANCE'), ...block(ob, 'TOTAL OPENING BALANCE'),
      head('RECEIPTS'), ...block(receipts, 'TOTAL RECEIPTS'),
      row('GRAND TOTAL INFLOW (O/B + RECEIPTS)', inflow, 'grand'),
    ],
    outflow: [
      head('TANKER DESPATCH'), ...block(despatch, 'TANKER SALES'),
      head('SACHET'), ...block(sales, 'SACHET SALES'),
      head('CURD AND OTHERS'), ...block(curd, 'TOTAL CURD AND OTHERS'),
      head('CLOSING BALANCE'),
      ...(cb ? [...block(cb, 'TOTAL CLOSING BALANCE'), row('GRAND TOTAL OUTFLOW (DISPOSALS + C/B)', outflow!, 'grand')] : [head('Closing stock not entered')]),
    ],
    summary: {
      inflow: sum([inflow]), outflow, variance,
      fat_pct: variance && inflow.fat ? r3((variance.fat / inflow.fat) * 100) : null,
      snf_pct: variance && inflow.snf ? r3((variance.snf / inflow.snf) * 100) : null,
    },
  };
}

export const SOLIDS_TITLE = 'MILK TOTAL SOLIDS REPORT';
export const COLUMNS = ['l', 'kg', 'fat_pct', 'snf_pct', 'sg', 'kg_fat', 'kg_snf'] as const;
const HEADS = ['Milk (Lit)', 'Milk (Kg)', 'Avg Fat %', 'Avg SNF %', 'Sp. Gr', 'Kg Fat', 'Kg SNF'];
const FORMATS = ['0', '0', '0.00', '0.00', '0.000', '0.000', '0.000'];
export const periodLabel = (from: string, to: string) => (from === to ? ddmmyyyy(to) : `${ddmmyyyy(from)} TO ${ddmmyyyy(to)}`);

export async function buildSolidsWorkbook(s: Solids, from: string, to: string, unionName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Total Solids', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 } });
  const thin = { style: 'thin' as const };
  const put = (r: number, c: number, value: ExcelJS.CellValue, bold = false, fmt?: string) => {
    const cell = ws.getCell(r, c);
    cell.value = value;
    cell.border = { top: thin, bottom: thin, left: thin, right: thin };
    cell.font = { name: 'Cambria', size: 10, bold };
    if (fmt) cell.numFmt = fmt;
  };
  ws.mergeCells('A1:P1');
  put(1, 1, unionName, true);
  ws.mergeCells('A2:P2');
  put(2, 1, `${SOLIDS_TITLE} - DATE: ${periodLabel(from, to)}`, true);
  ['Inflow', ...HEADS].forEach((v, c) => put(3, c + 1, v, true));
  ['Outflow', ...HEADS].forEach((v, c) => put(3, c + 9, v, true));
  const side = (rows: Row[], first: number) => rows.forEach((x, n) => {
    const bold = x.kind !== 'line';
    put(n + 4, first, x.label, bold);
    COLUMNS.forEach((k, c) => put(n + 4, first + c + 1, x[k], bold, FORMATS[c]));
  });
  side(s.inflow, 1);
  side(s.outflow, 9);
  let r = 5 + Math.max(s.inflow.length, s.outflow.length);
  ['Reconciliation', 'Milk (Lit)', 'Milk (Kg)', 'Kg Fat', 'Kg SNF'].forEach((v, c) => put(r, c + 1, v, true));
  const line = (label: string, a: Amount | null) => {
    r += 1;
    put(r, 1, label);
    [a?.l, a?.kg, a?.fat, a?.snf].forEach((v, c) => put(r, c + 2, v ?? null, false, '0.000'));
  };
  line('Total Inflow', s.summary.inflow);
  line('Total Outflow', s.summary.outflow);
  line('Variance / Gain (Outflow - Inflow)', s.summary.variance);
  for (let c = 2; c <= 5; c += 1) if (isShort(ws.getCell(r, c).value)) redFont(ws.getCell(r, c));
  r += 1;
  put(r, 1, 'Variance %');
  put(r, 4, s.summary.fat_pct, false, '0.000');
  put(r, 5, s.summary.snf_pct, false, '0.000');
  for (const c of [4, 5]) if (isShort(ws.getCell(r, c).value)) redFont(ws.getCell(r, c));
  [34, 11, 11, 9, 9, 8, 11, 11, 40, 11, 11, 9, 9, 8, 11, 11].forEach((w, c) => { ws.getColumn(c + 1).width = w; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
