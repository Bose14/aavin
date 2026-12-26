/**
 * The plant's STMT sheet (milk and cream stock statement): one column per product, the rows of the sheet, and the
 * separation box beside them. Quantities are litres (SMP, butter and butter oil in kg). Lines the app has no entry
 * for stay 0. Pure functions; the figures come from `stmtStore.ts`.
 */
import ExcelJS from 'exceljs';
import { ddmmyyyy, r3 } from './common';
import { STOCK_ENTRY_TYPES } from './stockEntryTypes';

export const STMT_COLUMNS = [
  { key: 'wm', label: 'WH.Milk', codes: ['WHOLE_MILK', 'MILK_2', 'MILK_3'] },
  { key: 'delite', label: 'DLT.Milk', codes: ['DELITE'] },
  { key: 'fcm', label: 'FC. Milk', codes: ['FCM'] },
  { key: 'std', label: 'STD.Milk', codes: ['STD'] },
  { key: 'pouch', label: 'DT.Milk(POUCH)', codes: ['SACHET_CURD'] },
  { key: 'cup', label: 'DT.Milk(CUP)', codes: ['TONED_MILK'] },
  { key: 'skim', label: 'SKIM. Milk', codes: ['SKIM_MILK'] },
  { key: 'cream', label: 'CREAM', codes: ['CREAM'] },
  { key: 'butter', label: 'BUTTER', codes: ['BUTTER', 'BUTTER_RECON'] },
  { key: 'oil', label: 'BUTTER- Oil', codes: ['BUTTER_OIL'] },
  { key: 'bm', label: 'BUTTER. Milk', codes: ['BUTTER_MILK'] },
  { key: 'rcon', label: 'R.Con.Milk', codes: ['RSM'] },
  { key: 'smp', label: 'SMP', codes: ['SMP'] },
  { key: 'water', label: 'Water', codes: ['WATER'] },
];

export const RECEIPT_ROWS = ['Receipts:BMCs', 'Re-Processing', 'Prepac RTN', 'Lab Sample RTN', 'Cream', 'Water Flushing', 'Rince Milk', 'Other Union'];
export const DISPOSAL_ROWS = ['To Other Union', 'To DLT Milk', 'To FC Milk', 'To STD Milk', 'To R.CON Milk', 'To Separation', 'To HMST', 'To MKT', 'To Convension', 'To Khoa', 'DT.Milk(POUCH)', 'DT.Milk(CUP)', 'To Lab Sampling'];

/** The product a batch made -> the disposal row of what it took. Anything else is a conversion. */
const BATCH_ROW: Record<string, string> = {
  DELITE: 'To DLT Milk', FCM: 'To FC Milk', STD: 'To STD Milk', RSM: 'To R.CON Milk', SACHET_CURD: 'DT.Milk(POUCH)', TONED_MILK: 'DT.Milk(CUP)',
};

/** One movement of the day: signed quantity in the product's own unit. `made` is the batch product for an issue. */
export interface StmtMove { code: string; type: string; qty: number; made?: string }

export interface SepBox { milk_l: number; fat: number; snf: number; cream_l: number; cream_fat: number; cream_snf: number; skim_fat: number; skim_snf: number }
export interface StmtInput { opening: Record<string, number>; moves: StmtMove[]; physical: Record<string, number>; sep: SepBox }

export type StmtKind = 'opening' | 'receipt' | 'disposal' | 'total' | 'closing' | 'physical' | 'difference' | 'head';
export interface StmtRow { label: string; kind: StmtKind; values: Array<number | null> }
export interface Stmt { rows: StmtRow[]; separation: Array<[string, number | null]> }

function rowOf(m: StmtMove): string {
  if (m.type === 'ISSUE_TO_PRODUCTION') return BATCH_ROW[m.made ?? ''] ?? 'To Convension';
  if (m.type === 'RECEIPT') return ['SMP', 'BUTTER', 'BUTTER_RECON', 'BUTTER_OIL'].includes(m.code) ? 'Receipts:BMCs' : 'Other Union';
  if (m.type.startsWith('DESPATCH_') || m.type === 'DAIRY_TRANSFER') return 'To Other Union';
  if (m.type.startsWith('RETURN_SACHET_') || m.type === 'RETURN_LEAKY_MILK') return 'Prepac RTN';
  const named: Record<string, string> = {
    RETURN_LAB_SAMPLE: 'Lab Sample RTN', RETURN_WATER_FLUSH: 'Water Flushing', RETURN_RINSE_MILK: 'Rince Milk',
    SEPARATION_MILK_OUT: 'To Separation', PACKING_MILK_OUT: 'To MKT', DISPATCH: 'To MKT', LOCAL_SALE: 'To MKT',
    TO_KHOA: 'To Khoa', LAB_SAMPLE: 'To Lab Sampling', LAB_SAMPLE_OUT: 'To Lab Sampling', CREAM_CONVERSION: 'To Convension',
  };
  // BMC receipts, prepared batches, separation output and butter milk returned are receipts; anything else going out is a conversion
  return named[m.type] ?? (STOCK_ENTRY_TYPES[m.type]?.direction === 'out' || m.qty < 0 ? 'To Convension' : 'Receipts:BMCs');
}

export function buildStmt(i: StmtInput): Stmt {
  const col = new Map(STMT_COLUMNS.flatMap((c, n) => c.codes.map((code) => [code, n] as const)));
  const empty = () => STMT_COLUMNS.map(() => 0);
  const lines = new Map([...RECEIPT_ROWS, ...DISPOSAL_ROWS].map((label) => [label, empty()]));
  const opening = empty();
  for (const [code, qty] of Object.entries(i.opening)) if (col.has(code)) opening[col.get(code)!] += qty;
  for (const m of i.moves) {
    const n = col.get(m.code);
    if (n === undefined) continue;
    if (m.type === 'OPENING') { opening[n] += m.qty; continue; }
    // the physical count is shown on its own row, not as a receipt or disposal
    if (m.type === 'PHYSICAL_ADJUSTMENT') continue;
    const label = rowOf(m);
    lines.get(label)![n] += DISPOSAL_ROWS.includes(label) ? -m.qty : m.qty;
  }
  const add = (labels: string[], start = empty()) => start.map((v, n) => r3(labels.reduce((a, l) => a + lines.get(l)![n], v)));
  const total = add(RECEIPT_ROWS, opening);
  const used = add(DISPOSAL_ROWS);
  const closing = total.map((v, n) => r3(v - used[n]));
  const counted = STMT_COLUMNS.map((c) => {
    const found = c.codes.filter((code) => i.physical[code] !== undefined);
    return found.length ? r3(found.reduce((a, code) => a + i.physical[code], 0)) : null;
  });
  const row = (label: string, kind: StmtKind, values: Array<number | null>): StmtRow => ({ label, kind, values });
  const rows: StmtRow[] = [
    row('OPENING BALANCE', 'opening', opening.map(r3)),
    ...RECEIPT_ROWS.map((l) => row(l, 'receipt', lines.get(l)!.map(r3))),
    row('TOTAL', 'total', total),
    row('Disposals:', 'head', STMT_COLUMNS.map(() => null)),
    ...DISPOSAL_ROWS.map((l) => row(l, 'disposal', lines.get(l)!.map(r3))),
    row('TOTAL', 'total', used),
    row('Closing Balance', 'closing', closing),
    row('physical', 'physical', counted),
    // blank where nothing was counted: a difference against no count would read as a shortage
    row('difference', 'difference', closing.map((v, n) => (counted[n] === null ? null : r3(v - counted[n]!)))),
  ];
  const s = i.sep;
  const separation: Stmt['separation'] = [
    ['WM', s.milk_l], ['Fat %', s.fat], ['SNF %', s.snf], ['TANK', null],
    ['Cream (Lts)', s.cream_l], ['Fat %', s.cream_fat], ['SNF %', s.cream_snf],
    ['SSM (Lts)', r3(s.milk_l - s.cream_l)], ['Fat %', s.skim_fat], ['SNF %', s.skim_snf],
  ];
  return { rows, separation };
}

export const STMT_TITLE = 'NKL-MILK AND CREAM STOCK STATEMENT';

/** The workbook laid out cell for cell as the sheet, with its own formulas for the totals. */
export async function buildStmtWorkbook(stmt: Stmt, date: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('STMT', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 } });
  const thin = { style: 'thin' as const };
  const box = (cell: ExcelJS.Cell, bold = false, size = 11) => {
    cell.border = { top: thin, bottom: thin, left: thin, right: thin };
    cell.font = { name: 'Cambria', size, bold };
  };
  const cols = STMT_COLUMNS.map((_, n) => String.fromCharCode(66 + n)); // B..O

  ws.mergeCells('A1:K1');
  ws.getCell('A1').value = STMT_TITLE;
  ws.getCell('L1').value = 'DATE';
  ws.getCell('M1').value = ddmmyyyy(date);
  ws.getCell('N1').value = 'SHIFT';
  for (const a of ['A1', 'L1', 'M1', 'N1', 'O1']) box(ws.getCell(a), true, a === 'A1' ? 14 : 11);
  ws.getCell('A1').alignment = { horizontal: 'center' };
  ['Particulars', ...STMT_COLUMNS.map((c) => c.label)].forEach((v, n) => {
    const cell = ws.getCell(2, n + 1);
    cell.value = v;
    box(cell, true, 10);
    cell.alignment = { horizontal: 'center', wrapText: true };
  });

  // rows 3..29 as on the sheet, a blank row, then physical (31) and difference (32)
  const totalRow = 3 + RECEIPT_ROWS.length + 2; // 13: the sheet keeps one empty receipt row (12)
  const usedRow = totalRow + 2 + DISPOSAL_ROWS.length; // 28
  const at = (r: StmtRow, index: number) => {
    if (r.kind === 'opening') return 3;
    if (r.kind === 'receipt') return 3 + index;
    if (r.kind === 'head') return totalRow + 1;
    if (r.kind === 'disposal') return totalRow + 2 + DISPOSAL_ROWS.indexOf(r.label);
    if (r.kind === 'total') return index === 1 + RECEIPT_ROWS.length ? totalRow : usedRow;
    return r.kind === 'closing' ? usedRow + 1 : r.kind === 'physical' ? usedRow + 3 : usedRow + 4;
  };
  for (let r = 3; r <= usedRow + 4; r += 1) for (let c = 1; c <= 15; c += 1) box(ws.getCell(r, c), c === 1 || r === totalRow || r === usedRow, c === 1 ? 12 : 11);
  stmt.rows.forEach((r, index) => {
    const n = at(r, index);
    ws.getCell(n, 1).value = r.label;
    cols.forEach((letter, c) => {
      const v = r.values[c];
      if (v === null) return;
      const cell = ws.getCell(`${letter}${n}`);
      const formula = r.kind === 'total' ? (n === totalRow ? `SUM(${letter}3:${letter}${totalRow - 1})` : `SUM(${letter}${totalRow + 1}:${letter}${usedRow - 1})`)
        : r.kind === 'closing' ? `${letter}${totalRow}-${letter}${usedRow}`
          : r.kind === 'difference' ? `${letter}${usedRow + 1}-${letter}${usedRow + 3}` : null;
      cell.value = formula ? { formula, result: v } : v;
      cell.numFmt = '0.##;-0.##;0';
    });
  });

  ws.mergeCells('P2:S2');
  ws.getCell('P2').value = 'Details of Separation';
  box(ws.getCell('P2'), true);
  // P3..Q19, with the sheet's gaps between the three groups
  const places = [3, 5, 6, 8, 10, 11, 12, 16, 18, 19];
  stmt.separation.forEach(([label, v], n) => {
    const r = places[n];
    ws.getCell(`P${r}`).value = label;
    ws.getCell(`Q${r}`).value = label === 'SSM (Lts)' ? { formula: 'Q3-Q10', result: v ?? 0 } : v;
    box(ws.getCell(`P${r}`), true);
    box(ws.getCell(`Q${r}`), true);
    if (v !== null) ws.getCell(`Q${r}`).numFmt = '0.##;-0.##;0';
  });
  ws.getCell(`L${usedRow + 7}`).value = 'DM (Dg)/M (Dg)';
  ws.getCell(`L${usedRow + 7}`).font = { name: 'Cambria', size: 12, bold: true };
  [22.9, 10.7, 10.7, 10.7, 10.7, 16.7, 14.3, 11.9, 10.7, 9.3, 13.9, 15.3, 12, 10.7, 9, 12.7, 10.7].forEach((w, c) => { ws.getColumn(c + 1).width = w; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
