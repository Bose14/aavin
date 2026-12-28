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

/** Average litres a day and the utilisation % that average makes. */
export interface UtilAvg { litres: number; util: number }
export interface UtilAvgRow { sno: number | null; team: string; cc_code: number | null; name: string; capacity: number; months: UtilAvg[]; year: UtilAvg }
export interface UtilAverages { months: { month: string; days: number }[]; year_days: number; rows: UtilAvgRow[]; total: UtilAvgRow | null }

const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0);

/**
 * Per BMC: each month's average daily milk and the year's. A day counts when the dairy has milk for it, so a day not
 * yet synced does not pull the average down, while a BMC that sent nothing on a counted day does count as zero.
 * The year's average is over all its counted days, not an average of the monthly figures.
 */
export function buildUtilAverages(days: UtilDay[]): UtilAverages {
  const counted = days.filter((d) => d.total.total > 0);
  const months = [...new Set(counted.map((d) => d.date.slice(0, 7)))].sort();
  const of = months.map((m) => counted.filter((d) => d.date.startsWith(m)));
  const summary = { months: months.map((month, i) => ({ month, days: of[i].length })), year_days: counted.length };
  if (!counted.length) return { ...summary, rows: [], total: null };

  const line = (first: UtilRow, find: (d: UtilDay) => UtilRow | undefined): UtilAvgRow => {
    const average = (list: UtilDay[]): UtilAvg => {
      const litres = sum(list.map((d) => find(d)?.total ?? 0)) / list.length;
      return { litres: r2(litres), util: utilisation(litres, first.capacity) };
    };
    return { sno: first.sno, team: first.team, cc_code: first.cc_code, name: first.name, capacity: first.capacity, months: of.map(average), year: average(counted) };
  };
  const last = counted[counted.length - 1];
  return {
    ...summary,
    rows: last.rows.map((r) => line(r, (d) => d.rows.find((x) => x.cc_code === r.cc_code && x.name === r.name))),
    total: line(last.total, (d) => d.total),
  };
}

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export async function buildUtilAverageWorkbook(data: UtilAverages, title: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Averages');
  const thin = { style: 'thin' as const };
  const box = (row: ExcelJS.Row) => row.eachCell({ includeEmpty: true }, (c) => { c.border = { top: thin, bottom: thin, left: thin, right: thin }; });
  const groups = [...data.months.map((m) => `${monthName(m.month)} (${m.days} days)`), `YEARLY AVERAGE (${data.year_days} days)`];
  ws.addRow([title]).font = { bold: true, size: 13 };
  const top = ws.addRow(['S.NO', 'NAME OF THE TEAM', 'CC-CODE', 'BMCs', 'CAPACITY (LTS)', ...groups.flatMap((g) => [g, ''])]);
  const sub = ws.addRow(['', '', '', '', '', ...groups.flatMap(() => ['AVG LTS/DAY', 'UTILIZATION -%'])]);
  for (let col = 1; col <= 5; col++) ws.mergeCells(2, col, 3, col);
  groups.forEach((_, i) => ws.mergeCells(2, 6 + i * 2, 2, 7 + i * 2));
  for (const row of [top, sub]) {
    row.font = { bold: true };
    row.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
    box(row);
  }
  [6, 12, 9, 36, 12, ...groups.flatMap(() => [13, 13])].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  for (const r of data.total ? [...data.rows, data.total] : []) {
    const figures = [...r.months, r.year];
    const row = ws.addRow([r.sno ?? '', r.team, r.cc_code ?? '', r.name, r.capacity, ...figures.flatMap((f) => [f.litres, f.util])]);
    figures.forEach((_, i) => { row.getCell(6 + i * 2).numFmt = '0'; row.getCell(7 + i * 2).numFmt = '0.00'; });
    if (r.sno === null) row.font = { bold: true };
    box(row);
  }
  ws.views = [{ state: 'frozen', ySplit: 3, xSplit: 4 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}
