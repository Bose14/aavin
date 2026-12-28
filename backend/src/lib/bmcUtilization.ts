import ExcelJS from 'exceljs';
import type { ReceiptDay, ReceiptRow } from './bmcReceipts';
import { ddmmyyyy, r2 } from './common';

/**
 * BMC Utilisation report, laid out like the union's sheet: per BMC per day, the morning and evening milk, their
 * total and that total as a percentage of the BMC's capacity; a TOTAL line closes each day. No database access here.
 */
export interface UtilRow {
  sno: number | null;
  date: string;
  team: string;
  cc_code: number | null;
  name: string;
  capacity: number;
  am: number;
  pm: number;
  total: number;
  util: number;
}
export interface UtilDay { date: string; rows: UtilRow[]; total: UtilRow }

/** Total ÷ capacity, to two decimals; 0 when no capacity is recorded. */
export const utilisation = (total: number, capacity: number) => (capacity > 0 ? r2((total / capacity) * 100) : 0);

const pick = (r: ReceiptRow): UtilRow => ({
  sno: r.sno, date: r.date, team: r.team, cc_code: r.cc_code, name: r.name, capacity: r.capacity,
  am: r.am, pm: r.pm, total: r.total, util: utilisation(r.total, r.capacity),
});

export const buildUtilDays = (days: ReceiptDay[]): UtilDay[] =>
  days.map((d) => ({ date: d.date, rows: d.rows.map(pick), total: pick(d.total) }));

export async function buildUtilWorkbook(days: UtilDay[], title: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BMC Utilisation');
  const thin = { style: 'thin' as const };
  const box = (row: ExcelJS.Row) => row.eachCell({ includeEmpty: true }, (c) => { c.border = { top: thin, bottom: thin, left: thin, right: thin }; });
  ws.addRow([title]).font = { bold: true, size: 13 };
  const top = ws.addRow(['S.NO', 'Date', 'NAME OF THE TEAM', 'CC-CODE', 'BMCs', 'CAPACITY (LTS)', 'RECEIPTS', '', 'TOTAL', 'Capacity Utilization -%']);
  const sub = ws.addRow(['', '', '', '', '', '', 'AM', 'PM', '', '']);
  for (const col of ['A', 'B', 'C', 'D', 'E', 'F', 'I', 'J']) ws.mergeCells(`${col}2:${col}3`);
  ws.mergeCells('G2:H2');
  for (const row of [top, sub]) {
    row.font = { bold: true };
    row.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
    box(row);
  }
  [6, 12, 12, 9, 36, 12, 10, 10, 10, 14].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  for (const day of days) {
    for (const r of [...day.rows, day.total]) {
      const row = ws.addRow([r.sno ?? '', ddmmyyyy(day.date), r.team, r.cc_code ?? '', r.name, r.capacity, r.am, r.pm, r.total, r.util]);
      row.getCell(10).numFmt = '0.00';
      if (r.sno === null) row.font = { bold: true };
      box(row);
    }
  }
  ws.views = [{ state: 'frozen', ySplit: 3 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}
