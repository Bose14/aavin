/**
 * Daily Milk Procurement - Average: one line per collection date, all BMCs and both shifts together.
 * Source is the BMC milk receipts synced from the portal (`portal_milk_shifts`).
 *   LIT FAT / LIT SNF = litres x fat or SNF % (as the portal gives it, shift by shift)
 *   MILK KG, KG FAT, KG SNF = the litre figures x milk density
 *   AVG FAT / SNF % = LIT FAT or SNF / litres (weighted, never an average of percentages)
 */
import ExcelJS from 'exceljs';
import { ddmmyyyy, r2 } from './common';

export const PROCUREMENT_REPORT = 'DAILY MILK PROCUREMENT \u2013 AVERAGE';
export const unionName = (unit: string) => `${unit.toUpperCase()} DISTRICT CO-OPERATIVE MILK PRODUCERS UNION LTD`;

export interface ShiftFigures { collection_date: string; litres: number | string; kg_fat: number | string; kg_snf: number | string }
export interface ProcurementRow {
  /** dd/mm/yyyy, or TOTAL. */
  name: string; date: string;
  milk_lit: number; milk_kg: number; lit_fat: number; lit_snf: number; kg_fat: number; kg_snf: number;
  avg_fat: number; avg_snf: number;
}

function line(name: string, date: string, lit: number, fat: number, snf: number, density: number): ProcurementRow {
  return {
    name, date,
    milk_lit: r2(lit), milk_kg: r2(lit * density),
    lit_fat: r2(fat), lit_snf: r2(snf), kg_fat: r2(fat * density), kg_snf: r2(snf * density),
    avg_fat: lit ? r2((fat / lit) * 100) : 0, avg_snf: lit ? r2((snf / lit) * 100) : 0,
  };
}

export function buildProcurement(shifts: ShiftFigures[], density: number): { rows: ProcurementRow[]; total: ProcurementRow } {
  const days = new Map<string, { lit: number; fat: number; snf: number }>();
  const all = { lit: 0, fat: 0, snf: 0 };
  for (const s of shifts) {
    const date = String(s.collection_date);
    const d = days.get(date) ?? { lit: 0, fat: 0, snf: 0 };
    for (const t of [d, all]) { t.lit += Number(s.litres); t.fat += Number(s.kg_fat); t.snf += Number(s.kg_snf); }
    days.set(date, d);
  }
  return {
    rows: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, d]) => line(ddmmyyyy(date), date, d.lit, d.fat, d.snf, density)),
    total: line('TOTAL', '', all.lit, all.fat, all.snf, density),
  };
}

export const PROCUREMENT_COLUMNS: Array<[keyof ProcurementRow, string, number]> = [
  ['milk_lit', 'MILK LIT', 0], ['milk_kg', 'MILK KG', 0], ['lit_fat', 'LIT FAT', 2], ['lit_snf', 'LIT SNF', 2],
  ['kg_fat', 'KG FAT', 2], ['kg_snf', 'KG SNF', 2], ['avg_fat', 'AVG FAT%', 2], ['avg_snf', 'AVG SNF%', 2],
];

export async function buildProcurementWorkbook(report: { rows: ProcurementRow[]; total: ProcurementRow }, unit: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Procurement', { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  [13, 13, 13, 11, 11, 11, 11, 11, 11].forEach((width, i) => { ws.getColumn(i + 1).width = width; });
  ws.addRow([unionName(unit)]);
  ws.addRow([PROCUREMENT_REPORT]);
  for (const n of [1, 2]) {
    ws.mergeCells(n, 1, n, 9);
    ws.getRow(n).font = { bold: true, size: 13 };
    ws.getRow(n).alignment = { horizontal: 'center' };
  }
  ws.addRow(['DATE', ...PROCUREMENT_COLUMNS.map((c) => c[1])]);
  for (const r of [...report.rows, report.total]) ws.addRow([r.name, ...PROCUREMENT_COLUMNS.map(([k]) => r[k])]);
  const thin = { style: 'thin' as const };
  for (let n = 3; n <= ws.rowCount; n++) {
    for (let c = 1; c <= 9; c++) {
      const cell = ws.getRow(n).getCell(c);
      cell.border = { top: thin, bottom: thin, left: thin, right: thin };
      if (n === 3 || n === ws.rowCount) cell.font = { bold: true };
      if (n === 3) cell.alignment = { horizontal: 'center' };
      else if (c > 1) cell.numFmt = PROCUREMENT_COLUMNS[c - 2][2] ? '0.00' : '0';
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
