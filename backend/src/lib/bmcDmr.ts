/**
 * BMC DMR loss statement ("RMT tender norms applied BMC wise - solid balancing statement"),
 * worked the way the dairy's own sheet works it, per BMC for a period:
 *
 *   DMR litres     = BMC Receipts: every AM and PM of the dates (the evening before is not counted)
 *   DMR fat / SNF  = those litres at the average DC fat / SNF of the tankers that carried them
 *   Difference     = what the tankers lost or gained between DC and acknowledgement, as a rate on the DMR litres
 *   Acknowledged   = DMR + difference, at the acknowledged fat / SNF
 *   Norms          = 30 kg per tanker (shared by litres) + 0.032% of the DMR litres
 *   Excess / short = difference + norms
 *
 * The tankers are those dispatched from the From date to the day after the To date, because the
 * last evening's milk leaves the next morning. Pure functions: no database access.
 */
import ExcelJS from 'exceljs';
import type { AckDay } from './milkAck';
import type { ReceiptDay } from './bmcReceipts';
import { periodSheetName } from './sheetName';
import { ddmmyyyy } from './common';

export interface DmrRow {
  name: string;
  /** Litres loaded on dispatches the union has not acknowledged yet (they add no norms yet). */
  pending_qty: number;
  // DMR (collected at the BMC)
  qty: number; lit_fat: number; lit_snf: number;
  // Acknowledged
  ack_qty: number; ack_lit_fat: number; ack_lit_snf: number;
  // Actual difference = acknowledged - DMR
  diff_qty: number; diff_fat: number; diff_snf: number;
  // Tanker tender norms
  kg30: number; kg30_lit: number; kg30_lit_fat: number; kg30_lit_snf: number;
  p032_fat: number; p032_snf: number;
  total_fat: number; total_snf: number;
  // Excess (+) / short (-) = actual difference + norms
  excess_fat: number; excess_snf: number;
}

export interface DmrReport { rows: DmrRow[]; total: DmrRow }

const NUM_KEYS = [
  'pending_qty', 'qty', 'lit_fat', 'lit_snf', 'ack_qty', 'ack_lit_fat', 'ack_lit_snf',
  'diff_qty', 'diff_fat', 'diff_snf', 'kg30', 'kg30_lit', 'kg30_lit_fat', 'kg30_lit_snf',
  'p032_fat', 'p032_snf', 'total_fat', 'total_snf', 'excess_fat', 'excess_snf',
] as const;

const blank = (name: string): DmrRow => {
  const r = { name } as DmrRow;
  for (const k of NUM_KEYS) r[k] = 0;
  return r;
};

/** One milk shift of a BMC as synced from the portal (the source of fat and SNF). */
export interface ShiftQuality { code: number; litres: number; avg_fat: number; avg_snf: number }

/** The milk collected at one BMC in the period. */
export interface Collected { code: number; name: string; qty: number; lit_fat: number; lit_snf: number }

/**
 * Litres come from the BMC Receipts report; fat and SNF are the litre-weighted average of the
 * BMC's shifts in the period, so a day with litres but no shift record still gets a quality.
 */
export function collectReceipts(days: ReceiptDay[], shifts: ShiftQuality[]): Collected[] {
  const quality = new Map<number, { litres: number; fat: number; snf: number }>();
  for (const s of shifts) {
    let q = quality.get(s.code);
    if (!q) quality.set(s.code, (q = { litres: 0, fat: 0, snf: 0 }));
    q.litres += s.litres;
    q.fat += s.litres * s.avg_fat;
    q.snf += s.litres * s.avg_snf;
  }
  const byCode = new Map<number, Collected>();
  for (const day of days) {
    for (const r of day.rows) {
      if (r.cc_code == null) continue;
      let c = byCode.get(r.cc_code);
      if (!c) byCode.set(r.cc_code, (c = { code: r.cc_code, name: r.name, qty: 0, lit_fat: 0, lit_snf: 0 }));
      c.qty += r.total;
    }
  }
  for (const c of byCode.values()) {
    const q = quality.get(c.code);
    if (!q || q.litres <= 0) continue;
    c.lit_fat = (c.qty * (q.fat / q.litres)) / 100;
    c.lit_snf = (c.qty * (q.snf / q.litres)) / 100;
  }
  return [...byCode.values()].filter((c) => c.qty > 0);
}

/** What the tankers carried from one BMC: all loads, and the part the union has acknowledged. */
interface Carried {
  sent: number; sent_fat: number; sent_snf: number;
  acked: number; ack: number; ack_fat: number; ack_snf: number;
  p032: number;
}

/** One line per BMC (CCs are not part of this statement). `days` are the Milk Ack rows of the tankers. */
export function buildDmr(days: AckDay[], collected: Collected[]): DmrReport {
  // matched on the CC code: imported history spells several BMC names differently
  const carried = new Map<string, Carried>();
  const byBmc = new Map<string, DmrRow>();
  // the statement is listed in BMC code (CC code) order
  for (const c of [...collected].sort((a, b) => a.code - b.code)) {
    const d = blank(c.name);
    d.qty = c.qty;
    d.lit_fat = c.lit_fat;
    d.lit_snf = c.lit_snf;
    byBmc.set(String(c.code), d);
  }
  for (const day of days) {
    for (const r of day.rows) {
      if (r.is_total || r.kind !== 'BMC') continue;
      const key = String(r.code ?? r.name);
      const d = byBmc.get(key);
      if (!d) continue; // nothing collected there in the period
      let t = carried.get(key);
      if (!t) carried.set(key, (t = { sent: 0, sent_fat: 0, sent_snf: 0, acked: 0, ack: 0, ack_fat: 0, ack_snf: 0, p032: 0 }));
      t.sent += r.qty;
      t.sent_fat += r.lit_fat;
      t.sent_snf += r.lit_snf;
      if (!r.acked) {
        d.pending_qty += r.qty;
        continue;
      }
      t.acked += r.qty;
      t.ack += r.ack_qty ?? 0;
      t.ack_fat += r.ack_lit_fat ?? 0;
      t.ack_snf += r.ack_lit_snf ?? 0;
      t.p032 += r.p032_fat ?? 0;
      d.kg30 += r.kg30 ?? 0;
      d.kg30_lit += r.kg30_lit ?? 0;
      d.kg30_lit_fat += r.kg30_lit_fat ?? 0;
      d.kg30_lit_snf += r.kg30_lit_snf ?? 0;
    }
  }
  for (const [key, d] of byBmc) {
    const t = carried.get(key);
    if (!t) continue;
    if (t.sent > 0) {
      d.lit_fat = (d.qty * t.sent_fat) / t.sent;
      d.lit_snf = (d.qty * t.sent_snf) / t.sent;
    }
    if (t.acked <= 0) continue;
    const share = d.qty / t.acked;
    d.diff_qty = (t.ack - t.acked) * share;
    d.ack_qty = d.qty + d.diff_qty;
    d.ack_lit_fat = t.ack > 0 ? (d.ack_qty * t.ack_fat) / t.ack : 0;
    d.ack_lit_snf = t.ack > 0 ? (d.ack_qty * t.ack_snf) / t.ack : 0;
    d.diff_fat = d.ack_lit_fat - d.lit_fat;
    d.diff_snf = d.ack_lit_snf - d.lit_snf;
    d.p032_fat = d.p032_snf = t.p032 * share;
    d.total_fat = d.kg30_lit_fat + d.p032_fat;
    d.total_snf = d.kg30_lit_snf + d.p032_snf;
    d.excess_fat = d.diff_fat + d.total_fat;
    d.excess_snf = d.diff_snf + d.total_snf;
  }
  const rows = [...byBmc.values()];
  const total = blank('Grand Total');
  for (const r of rows) for (const k of NUM_KEYS) total[k] += r[k];
  return { rows, total };
}

const thin = { style: 'thin' as const };
const box = { top: thin, bottom: thin, left: thin, right: thin };

const COLS: Array<{ key: (typeof NUM_KEYS)[number]; head: string; fmt: string }> = [
  { key: 'qty', head: 'QTY (LIT)', fmt: '#,##0' },
  { key: 'lit_fat', head: 'LIT FAT', fmt: '#,##0.00' },
  { key: 'lit_snf', head: 'LIT SNF', fmt: '#,##0.00' },
  { key: 'ack_qty', head: 'QTY (LIT)', fmt: '#,##0.0' },
  { key: 'ack_lit_fat', head: 'LIT FAT', fmt: '#,##0.00' },
  { key: 'ack_lit_snf', head: 'LIT SNF', fmt: '#,##0.00' },
  { key: 'diff_qty', head: 'QTY (LIT)', fmt: '#,##0.00' },
  { key: 'diff_fat', head: 'LIT FAT', fmt: '#,##0.00' },
  { key: 'diff_snf', head: 'LIT SNF', fmt: '#,##0.00' },
  { key: 'kg30', head: 'MILK KG-30+/-', fmt: '#,##0.00' },
  { key: 'kg30_lit', head: 'MILK LIT', fmt: '#,##0.00' },
  { key: 'kg30_lit_fat', head: 'LIT FAT', fmt: '#,##0.00' },
  { key: 'kg30_lit_snf', head: 'LIT SNF', fmt: '#,##0.00' },
  { key: 'p032_fat', head: '0.032 LIT FAT', fmt: '#,##0.00' },
  { key: 'p032_snf', head: '0.032 LIT SNF', fmt: '#,##0.00' },
  { key: 'total_fat', head: 'TOTAL LIT FAT', fmt: '#,##0.00' },
  { key: 'total_snf', head: 'TOTAL LIT SNF', fmt: '#,##0.00' },
  { key: 'excess_fat', head: 'LIT FAT', fmt: '#,##0.00' },
  { key: 'excess_snf', head: 'LIT SNF', fmt: '#,##0.00' },
];

/** Excel file in the layout of the BMC DMR loss sheet. */
export async function buildDmrWorkbook(report: DmrReport, unitName: string, from: string, to: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(periodSheetName(from, to));
  const lastCol = 2 + COLS.length;

  ws.addRow([`${unitName.toUpperCase()} UNION`]).font = { bold: true, size: 13 };
  const sub = ws.addRow(['RMT TENDER NORMS APPLIED BMC WISE - SOLID BALANCING STATEMENT']);
  sub.font = { bold: true };
  ws.getCell(2, lastCol - 3).value = `${ddmmyyyy(from)} to ${ddmmyyyy(to)}`;
  ws.getCell(2, lastCol - 3).font = { bold: true };

  const groups: Array<[string, number, number]> = [
    ['DMR', 3, 5], ['Acknowledgement', 6, 8], ['Actual Diff', 9, 11], ['Tanker Tender Norms', 12, 19], ['Excess/Short', 20, 21],
  ];
  const g = ws.addRow(['S.NO', 'NAME OF THE BMC/CC']);
  for (const [label, a] of groups) g.getCell(a).value = label;
  const h = ws.addRow(['', '', ...COLS.map((c) => c.head)]);
  for (const [, a, b] of groups) ws.mergeCells(g.number, a, g.number, b);
  ws.mergeCells(g.number, 1, h.number, 1);
  ws.mergeCells(g.number, 2, h.number, 2);
  for (const r of [g, h]) {
    r.font = { bold: true };
    r.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
    r.eachCell({ includeEmpty: true }, (c) => { c.border = box; });
  }
  h.height = 32;

  report.rows.forEach((r, i) => {
    const row = ws.addRow([i + 1, r.name, ...COLS.map((c) => r[c.key])]);
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.border = box;
      if (col > 2) cell.numFmt = COLS[col - 3].fmt;
    });
  });
  const t = ws.addRow(['', report.total.name, ...COLS.map((c) => report.total[c.key])]);
  t.font = { bold: true };
  t.eachCell({ includeEmpty: true }, (cell, col) => {
    cell.border = box;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F4FC' } };
    if (col > 2) cell.numFmt = COLS[col - 3].fmt;
  });

  ws.getColumn(1).width = 6;
  ws.getColumn(2).width = 28;
  for (let c = 3; c <= lastCol; c++) ws.getColumn(c).width = 12;
  ws.views = [{ state: 'frozen', ySplit: 4, xSplit: 2 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}
