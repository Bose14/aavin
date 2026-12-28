/**
 * BMC profit / loss: for each BMC over a period, what its invoices sent against what the union acknowledged
 * (quantity, fat and SNF), and whether it gained or lost solids. Only acknowledged invoices are compared, so
 * each line reconciles (acknowledged - invoice = difference). Pure functions over the Milk ACK rows.
 */
import ExcelJS from 'exceljs';
import type { AckDay } from './milkAck';
import { ddmmyyyy, r2, r3 } from './common';

export interface ProfitLossRow {
  code: number | null; name: string; result: '' | 'PROFIT' | 'LOSS';
  inv_qty: number; inv_fat: number; inv_snf: number; inv_fat_kg: number; inv_snf_kg: number;
  ack_qty: number; ack_fat: number; ack_snf: number; ack_fat_kg: number; ack_snf_kg: number;
  diff_qty: number; diff_fat_kg: number; diff_snf_kg: number; diff_solids_kg: number;
  /** litres on invoices not acknowledged yet (not in any other column) */
  pending_qty: number;
}

export interface ProfitLossReport { rows: ProfitLossRow[]; total: ProfitLossRow }

interface Sums { q: number; lf: number; ls: number; kf: number; ks: number }
interface Acc { code: number | null; name: string; inv: Sums; ack: Sums; pending: number }

const sums = (): Sums => ({ q: 0, lf: 0, ls: 0, kf: 0, ks: 0 });
const blank = (code: number | null, name: string): Acc => ({ code, name, inv: sums(), ack: sums(), pending: 0 });
const add = (a: Sums, b: Sums) => { a.q += b.q; a.lf += b.lf; a.ls += b.ls; a.kf += b.kf; a.ks += b.ks; };

function finish(a: Acc): ProfitLossRow {
  const pct = (part: number, qty: number) => (qty > 0 ? r2((part / qty) * 100) : 0);
  const fat = r3(a.ack.kf - a.inv.kf);
  const snf = r3(a.ack.ks - a.inv.ks);
  const solids = r3(fat + snf);
  return {
    code: a.code, name: a.name, result: a.inv.q <= 0 ? '' : solids < 0 ? 'LOSS' : 'PROFIT',
    inv_qty: r2(a.inv.q), inv_fat: pct(a.inv.lf, a.inv.q), inv_snf: pct(a.inv.ls, a.inv.q), inv_fat_kg: r3(a.inv.kf), inv_snf_kg: r3(a.inv.ks),
    ack_qty: r2(a.ack.q), ack_fat: pct(a.ack.lf, a.ack.q), ack_snf: pct(a.ack.ls, a.ack.q), ack_fat_kg: r3(a.ack.kf), ack_snf_kg: r3(a.ack.ks),
    diff_qty: r2(a.ack.q - a.inv.q), diff_fat_kg: fat, diff_snf_kg: snf, diff_solids_kg: solids,
    pending_qty: r2(a.pending),
  };
}

/** One line per BMC (CCs are left out), the biggest loss first and the biggest profit last. */
export function buildProfitLoss(days: AckDay[]): ProfitLossReport {
  // matched on the CC code: imported history spells several BMC names differently
  const by = new Map<string, Acc>();
  for (const day of days) {
    for (const r of day.rows) {
      if (r.is_total || r.kind !== 'BMC') continue;
      const key = String(r.code ?? r.name);
      let a = by.get(key);
      if (!a) by.set(key, (a = blank(r.code, r.name)));
      if (!r.acked || r.ack_qty == null) { a.pending += r.qty; continue; }
      add(a.inv, { q: r.qty, lf: r.lit_fat, ls: r.lit_snf, kf: r.kg_fat, ks: r.kg_snf });
      add(a.ack, { q: r.ack_qty, lf: r.ack_lit_fat ?? 0, ls: r.ack_lit_snf ?? 0, kf: r.ack_kg_fat ?? 0, ks: r.ack_kg_snf ?? 0 });
    }
  }
  const t = blank(null, 'TOTAL');
  for (const a of by.values()) { add(t.inv, a.inv); add(t.ack, a.ack); t.pending += a.pending; }
  const rows = [...by.values()].map(finish).sort((x, y) => x.diff_solids_kg - y.diff_solids_kg || x.name.localeCompare(y.name));
  return { rows, total: finish(t) };
}

const COLS: Array<[keyof ProfitLossRow, string, string]> = [
  ['inv_qty', 'QTY (L)', '#,##0'], ['inv_fat', 'FAT %', '0.00'], ['inv_snf', 'SNF %', '0.00'], ['inv_fat_kg', 'KG FAT', '#,##0.00'], ['inv_snf_kg', 'KG SNF', '#,##0.00'],
  ['ack_qty', 'QTY (L)', '#,##0'], ['ack_fat', 'FAT %', '0.00'], ['ack_snf', 'SNF %', '0.00'], ['ack_fat_kg', 'KG FAT', '#,##0.00'], ['ack_snf_kg', 'KG SNF', '#,##0.00'],
  ['diff_qty', 'QTY (L)', '#,##0'], ['diff_fat_kg', 'KG FAT', '#,##0.00'], ['diff_snf_kg', 'KG SNF', '#,##0.00'], ['diff_solids_kg', 'KG SOLIDS', '#,##0.00'],
];

export async function buildProfitLossWorkbook(report: ProfitLossReport, unitName: string, from: string, to: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('BMC Profit Loss');
  ws.addRow([`${unitName.toUpperCase()} UNION`]).font = { bold: true, size: 13 };
  ws.addRow([`BMC WISE PROFIT / LOSS - INVOICE vs ACKNOWLEDGEMENT - ${ddmmyyyy(from)} to ${ddmmyyyy(to)}`]).font = { bold: true };
  const group = ws.addRow(['S.NO', 'CC-CODE', 'NAME OF THE BMC', 'RESULT', 'INVOICE', '', '', '', '', 'ACKNOWLEDGEMENT', '', '', '', '', 'DIFFERENCE']);
  const head = ws.addRow(['', '', '', '', ...COLS.map((c) => c[1])]);
  for (let c = 1; c <= 4; c++) ws.mergeCells(group.number, c, head.number, c);
  ws.mergeCells(group.number, 5, group.number, 9);
  ws.mergeCells(group.number, 10, group.number, 14);
  ws.mergeCells(group.number, 15, group.number, 18);
  const thin = { style: 'thin' as const };
  const box = { top: thin, bottom: thin, left: thin, right: thin };
  for (const row of [group, head]) {
    row.font = { bold: true };
    row.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    row.eachCell({ includeEmpty: true }, (c) => { c.border = box; });
  }
  [...report.rows, report.total].forEach((r, i) => {
    const isTotal = r === report.total;
    const row = ws.addRow([isTotal ? '' : i + 1, r.code ?? '', r.name, r.result, ...COLS.map(([k]) => r[k])]);
    if (isTotal) row.font = { bold: true };
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.border = box;
      if (col > 4) cell.numFmt = COLS[col - 5][2];
      if ((col === 4 && r.result === 'LOSS') || (col >= 15 && Number(cell.value) < 0)) cell.font = { bold: isTotal, color: { argb: 'FFC00000' } };
    });
  });
  [6, 9, 28, 9, ...COLS.map(() => 11)].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.views = [{ state: 'frozen', ySplit: 4, xSplit: 3 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}
