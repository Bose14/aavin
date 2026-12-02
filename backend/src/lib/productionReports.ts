/**
 * Production unit reports built from the Milk ACK statement rows (what each BMC sent on its invoice against what
 * the dairy acknowledged): the Milk Receipt Register (DMPDD Form 1) and the BMC-wise receipt and loss statement
 * (audit formats 8 and 9). Pure functions over the statement rows; the data comes from loadAckDays.
 */
import ExcelJS from 'exceljs';
import type { AckDay, AckRow } from './milkAck';

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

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

export interface BmcLossRow {
  code: number | null; name: string; kind: string;
  loads: number; not_acked: number;
  inv_qty: number; inv_fat_kg: number; inv_snf_kg: number;
  ack_qty: number; ack_fat_kg: number; ack_snf_kg: number;
  diff_qty: number; diff_fat_kg: number; diff_snf_kg: number;
  /** difference as % of what was sent, over the acknowledged invoices only */
  diff_qty_pct: number | null; diff_fat_pct: number | null; diff_snf_pct: number | null;
}

/**
 * One line per BMC/CC over the period. The sent side counts every invoice; the difference compares acknowledged
 * invoices only, so milk still on its way does not show up as a loss.
 */
export function buildBmcLoss(days: AckDay[]): { rows: BmcLossRow[]; total: BmcLossRow } {
  type Acc = { code: number | null; name: string; kind: string; loads: number; not_acked: number; iq: number; if: number; is: number; aq: number; af: number; as: number; sq: number; sf: number; ss: number };
  const blank = (code: number | null, name: string, kind: string): Acc => ({ code, name, kind, loads: 0, not_acked: 0, iq: 0, if: 0, is: 0, aq: 0, af: 0, as: 0, sq: 0, sf: 0, ss: 0 });
  const by = new Map<string, Acc>();
  for (const d of days) {
    for (const r of d.rows as AckRow[]) {
      if (r.is_total) continue;
      const key = `${r.code ?? ''}|${labelOf(r)}`;
      const a = by.get(key) ?? blank(r.code, labelOf(r), r.kind);
      a.loads += 1;
      a.iq += r.qty; a.if += r.kg_fat; a.is += r.kg_snf;
      if (r.acked && r.ack_qty != null) {
        a.aq += r.ack_qty; a.af += r.ack_kg_fat ?? 0; a.as += r.ack_kg_snf ?? 0;
        a.sq += r.qty; a.sf += r.kg_fat; a.ss += r.kg_snf;
      } else a.not_acked += 1;
      by.set(key, a);
    }
  }
  const fin = (a: Acc): BmcLossRow => {
    const pct = (diff: number, base: number) => (base > 0 ? r2((diff / base) * 100) : null);
    const dq = a.aq - a.sq; const df = a.af - a.sf; const ds = a.as - a.ss;
    return {
      code: a.code, name: a.name, kind: a.kind, loads: a.loads, not_acked: a.not_acked,
      inv_qty: r2(a.iq), inv_fat_kg: r3(a.if), inv_snf_kg: r3(a.is),
      ack_qty: r2(a.aq), ack_fat_kg: r3(a.af), ack_snf_kg: r3(a.as),
      diff_qty: r2(dq), diff_fat_kg: r3(df), diff_snf_kg: r3(ds),
      diff_qty_pct: pct(dq, a.sq), diff_fat_pct: pct(df, a.sf), diff_snf_pct: pct(ds, a.ss),
    };
  };
  const all = [...by.values()].sort((x, y) => (x.code ?? 1e9) - (y.code ?? 1e9) || x.name.localeCompare(y.name));
  const t = blank(null, 'TOTAL', '');
  for (const a of all) for (const k of ['loads', 'not_acked', 'iq', 'if', 'is', 'aq', 'af', 'as', 'sq', 'sf', 'ss'] as const) t[k] += a[k];
  return { rows: all.map(fin), total: fin(t) };
}

const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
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

export async function buildBmcLossWorkbook(r: { rows: BmcLossRow[]; total: BmcLossRow }, from: string, to: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  sheet(wb, 'BMC-wise receipt and loss', `BMC-wise milk receipt and loss - ${ddmmyyyy(from)} to ${ddmmyyyy(to)}`,
    ['BMC code', 'Name of BMC / CC', 'Loads', 'Not acknowledged',
      'Sent: Qty (L)', 'Fat (kg)', 'SNF (kg)', 'Received: Qty (L)', 'Fat (kg)', 'SNF (kg)',
      'Difference: Qty (L)', 'Fat (kg)', 'SNF (kg)', 'Qty %', 'Fat %', 'SNF %'],
    [...r.rows, r.total].map((x) => [x.code, x.name, x.loads, x.not_acked, x.inv_qty, x.inv_fat_kg, x.inv_snf_kg, x.ack_qty, x.ack_fat_kg, x.ack_snf_kg,
      x.diff_qty, x.diff_fat_kg, x.diff_snf_kg, x.diff_qty_pct, x.diff_fat_pct, x.diff_snf_pct]),
    [9, 30, 7, 13, 12, 10, 10, 12, 10, 10, 12, 10, 10, 8, 8, 8], true);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
