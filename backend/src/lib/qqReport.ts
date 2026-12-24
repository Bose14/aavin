/**
 * Q & Q report (Quantity and Quality): for one day, what each BMC invoiced on a tanker (quantity, fat, SNF), what the
 * dairy acknowledged, and the difference (acknowledged - invoice). Laid out as the union's daily sheet.
 * Built from the Milk ACK statement rows, so the figures are the same as there. The invoice number is the BMC's
 * advice number (DC number when it has none).
 */
import ExcelJS from 'exceljs';
import type { AckDay } from './milkAck';
import { ddmmyyyy } from './common';

export interface QqRow {
  bmc: string; dest: string; tanker: string; invoice_no: string;
  qty: number; fat: number; snf: number;
  ack_qty: number | null; ack_fat: number | null; ack_snf: number | null;
  diff_qty: number | null; diff_fat: number | null; diff_snf: number | null;
}
export interface QqTotal { qty: number; ack_qty: number; diff_qty: number }

export const QQ_NOTE = 'IN THE ATTACHED BMC REPORT (INVOICE & ACKNOWLEDGEMENT). THE HIGHLIGHTED VALUES IN FAT% & SNF% OF DIFFERENCE COLUMN IS SUBMITTED FOR KIND PERUSAL & FURTHER ACTION IN THIS REGARD OF THE CONCERN.';
export const QQ_SIGNATURES = ['DM(Dg)', 'AGM(Dg)'];
export const qqTitle = (unit: string) => `${unit.toUpperCase()} BMCs - TANKER Milk Quantity and Quality Report`;

const minus = (a: number | null, b: number) => (a == null ? null : Math.round((a - b) * 10000) / 10000);

/** BMC lines only (TOTAL lines and dairy-to-dairy transfers are not part of this report). */
export function buildQqRows(days: AckDay[]): QqRow[] {
  return days.flatMap((d) => d.rows).filter((r) => !r.is_total && r.kind === 'BMC').map((r) => ({
    bmc: r.name, dest: r.dest, tanker: r.tanker, invoice_no: r.inv_no,
    qty: r.qty, fat: r.fat, snf: r.snf,
    ack_qty: r.ack_qty, ack_fat: r.ack_fat, ack_snf: r.ack_snf,
    diff_qty: minus(r.ack_qty, r.qty), diff_fat: minus(r.ack_fat, r.fat), diff_snf: minus(r.ack_snf, r.snf),
  }));
}

/** Only the quantities are totalled, as on the sheet. */
export function qqTotal(rows: QqRow[]): QqTotal {
  const sum = (k: 'qty' | 'ack_qty' | 'diff_qty') => Math.round(rows.reduce((t, r) => t + (r[k] ?? 0), 0) * 100) / 100;
  return { qty: sum('qty'), ack_qty: sum('ack_qty'), diff_qty: sum('diff_qty') };
}

/** The latest few distinct dates of a newest-first list of trips, offered when the chosen date has no line. */
export function recentDates(trips: Array<{ trip_date?: unknown }>, limit = 7): string[] {
  return [...new Set(trips.map((t) => String(t.trip_date ?? '')).filter(Boolean))].slice(0, limit);
}

const thin = { style: 'thin' as const };
const box = { top: thin, bottom: thin, left: thin, right: thin };

export async function buildQqWorkbook(rows: QqRow[], unit: string, date: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(String(Number(date.slice(8, 10))), { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  [6, 30, 7, 14, 11, 10, 8, 8, 10, 8, 8, 10, 8, 8].forEach((width, i) => { ws.getColumn(i + 1).width = width; });

  ws.getCell('A1').value = qqTitle(unit);
  ws.mergeCells('A1:L1');
  ws.getCell('M1').value = ddmmyyyy(date);
  ws.mergeCells('M1:N1');
  ws.getRow(2).values = ['S.NO', 'NAME OF THE BMC', 'DEST', 'Tanker No', 'Invoice No', 'Invoice', '', '', 'Acknowledged', '', '', 'Difference in', '', ''];
  ws.getRow(3).values = ['', '', '', '', '', 'Qty in lit', 'Fat%', 'SNF%', 'ACK QTY', 'Fat%', 'SNF%', 'Qty in lit', 'Fat%', 'SNF%'];
  for (const range of ['A2:A3', 'B2:B3', 'C2:C3', 'D2:D3', 'E2:E3', 'F2:H2', 'I2:K2', 'L2:N2']) ws.mergeCells(range);

  const first = 4;
  rows.forEach((r, i) => {
    const n = first + i;
    const diff = (a: string, b: string, result: number | null) => (result == null ? null : { formula: `${a}${n}-${b}${n}`, result });
    ws.getRow(n).values = [
      i + 1, r.bmc, r.dest, r.tanker, /^[1-9]\d*$/.test(r.invoice_no) ? Number(r.invoice_no) : r.invoice_no,
      r.qty, r.fat, r.snf, r.ack_qty, r.ack_fat, r.ack_snf,
      diff('I', 'F', r.diff_qty), diff('J', 'G', r.diff_fat), diff('K', 'H', r.diff_snf),
    ];
  });
  const totalRow = first + rows.length;
  const total = qqTotal(rows);
  if (rows.length > 0) {
    ws.getCell(`B${totalRow}`).value = 'TOTAL';
    for (const [col, result] of [['F', total.qty], ['I', total.ack_qty], ['L', total.diff_qty]] as const) {
      ws.getCell(`${col}${totalRow}`).value = { formula: `SUM(${col}${first}:${col}${totalRow - 1})`, result };
    }
    ws.getRow(totalRow).font = { bold: true };
  }
  for (let n = 1; n <= totalRow; n++) {
    for (let c = 1; c <= 14; c++) {
      const cell = ws.getRow(n).getCell(c);
      cell.border = box;
      if (n <= 3) { cell.font = { bold: true }; cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; }
      else if (c >= 6) cell.numFmt = c === 6 || c === 9 || c === 12 ? '0' : '0.00';
    }
  }
  // negative differences are highlighted, which is what the note below refers to
  ws.addConditionalFormatting({
    ref: `L${first}:N${totalRow}`,
    rules: [{ type: 'cellIs', operator: 'lessThan', formulae: ['0'], priority: 1, style: { font: { color: { argb: 'FF9C0006' } }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFFC7CE' } } } }],
  });

  const noteRow = totalRow + 1;
  ws.getCell(`A${noteRow}`).value = QQ_NOTE;
  ws.getCell(`A${noteRow}`).alignment = { wrapText: true, vertical: 'top' };
  ws.mergeCells(`A${noteRow}:N${noteRow + 1}`);
  ws.getRow(noteRow).height = 24;
  ws.getCell(`K${noteRow + 4}`).value = QQ_SIGNATURES[0];
  ws.getCell(`M${noteRow + 4}`).value = QQ_SIGNATURES[1];
  return Buffer.from(await wb.xlsx.writeBuffer());
}
