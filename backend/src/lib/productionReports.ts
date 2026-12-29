/**
 * Production unit reports built from the Milk ACK statement rows (what each BMC sent on its invoice against what
 * the dairy acknowledged): the Milk Receipt Register (DMPDD Form 1). Pure functions over the statement rows; the data comes from loadAckDays.
 */
import ExcelJS from 'exceljs';
import type { AckDay, AckRow } from './milkAck';
import { ddmmyyyy } from './common';


export interface RegisterRow {
  date: string; shift: string; invoice_no: string; source_code: number | null; source: string; tanker: string; milk_type: string;
  inv_qty: number; inv_fat_pct: number; inv_snf_pct: number; inv_fat_kg: number; inv_snf_kg: number;
  acked: boolean;
  ack_qty: number | null; ack_fat_pct: number | null; ack_snf_pct: number | null; ack_fat_kg: number | null; ack_snf_kg: number | null;
  diff_qty: number | null; diff_fat_kg: number | null; diff_snf_kg: number | null;
}

/** Name to show: CC to CC lines carry no name on the statement, so they are named by where they went. */
const labelOf = (r: AckRow) => r.name || (r.kind === 'CC' ? `DAIRY TO DAIRY - ${r.dest}` : '');

/** Each invoice line of each day (the daily total rows are left out). */
export function buildReceiptRegister(days: AckDay[]): RegisterRow[] {
  const out: RegisterRow[] = [];
  for (const d of days) {
    for (const r of d.rows) {
      if (r.is_total) continue;
      out.push({
        date: r.date, shift: r.shift, invoice_no: r.inv_no, source_code: r.code, source: labelOf(r), tanker: r.tanker, milk_type: r.milk_type,
        inv_qty: r.qty, inv_fat_pct: r.fat, inv_snf_pct: r.snf, inv_fat_kg: r.kg_fat, inv_snf_kg: r.kg_snf,
        acked: r.acked,
        ack_qty: r.ack_qty, ack_fat_pct: r.ack_fat, ack_snf_pct: r.ack_snf, ack_fat_kg: r.ack_kg_fat, ack_snf_kg: r.ack_kg_snf,
        diff_qty: r.qty_diff, diff_fat_kg: r.diff_fat_kg, diff_snf_kg: r.diff_snf_kg,
      });
    }
  }
  return out;
}

const thin = { style: 'thin' as const };
const box = { top: thin, bottom: thin, left: thin, right: thin };

function sheet(wb: ExcelJS.Workbook, name: string, title: string, headers: string[], rows: Array<Array<string | number | null>>, widths: number[], boldLast = false) {
  const ws = wb.addWorksheet(name);
  ws.addRow([title]).font = { bold: true, size: 13 };
  const head = ws.addRow(headers);
  head.font = { bold: true };
  head.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
  head.height = 40;
  head.eachCell((c) => { c.border = box; });
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  rows.forEach((r, i) => {
    const row = ws.addRow(r);
    row.eachCell({ includeEmpty: true }, (c) => { c.border = box; });
    if (boldLast && i === rows.length - 1) row.font = { bold: true };
  });
  ws.views = [{ state: 'frozen', ySplit: 2 }];
}

export async function buildRegisterWorkbook(rows: RegisterRow[], from: string, to: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  sheet(wb, 'Milk Receipt Register', `Milk Receipt Register (Tanker) - ${ddmmyyyy(from)} to ${ddmmyyyy(to)}`,
    ['Date', 'Shift', 'Invoice / DC No', 'BMC code', 'Received from', 'Tanker No', 'Type of milk',
      'As per invoice: Qty (L)', 'Fat %', 'SNF %', 'Fat (kg)', 'SNF (kg)',
      'As per acknowledgement: Qty (L)', 'Fat %', 'SNF %', 'Fat (kg)', 'SNF (kg)',
      'Difference: Qty (L)', 'Fat (kg)', 'SNF (kg)'],
    rows.map((r) => [ddmmyyyy(r.date), r.shift, r.invoice_no, r.source_code, r.source, r.tanker, r.milk_type,
      r.inv_qty, r.inv_fat_pct, r.inv_snf_pct, r.inv_fat_kg, r.inv_snf_kg,
      r.ack_qty, r.ack_fat_pct, r.ack_snf_pct, r.ack_fat_kg, r.ack_snf_kg,
      r.diff_qty, r.diff_fat_kg, r.diff_snf_kg]),
    [11, 8, 12, 9, 28, 13, 9, 12, 7, 7, 10, 10, 14, 7, 7, 10, 10, 11, 9, 9]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
