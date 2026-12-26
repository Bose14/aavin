/**
 * Product register: the stock ledger laid out as a dairy's product-wise ledger (receipts by source, disposals by
 * destination) for a range of dates. It only reads `mfg_stock_ledger`, so nothing is entered twice, and every
 * movement lands on exactly one head: opening + receipts - disposals + gain/loss = closing.
 */
import ExcelJS from 'exceljs';
import { STOCK_ENTRY_TYPES } from './stockEntryTypes';
import { addDays, ddmmyyyy, r3 } from './common';

export interface RegisterRaw {
  product_id: number; entry_date: string; movement_type: string; doc_id: number | null;
  qty_kg: number; qty_l: number | null; qty_nos: number | null; kg_fat: number; kg_snf: number;
  /** A process entry keeps the process name here. */
  note?: string | null;
}
export interface Amount { qty: number; fat: number; snf: number }
export interface Head { key: string; label: string; side: 'receipt' | 'disposal'; rank: number }
export interface RegisterLine {
  date: string; opening: Amount; values: Record<string, Amount>;
  received: Amount; disposed: Amount; gain: Amount; closing: Amount;
}
export interface Register { heads: Head[]; days: RegisterLine[]; total: RegisterLine }

const zero = (): Amount => ({ qty: 0, fat: 0, snf: 0 });
const add = (a: Amount, b: Amount, sign = 1): Amount => ({ qty: r3(a.qty + sign * b.qty), fat: r3(a.fat + sign * b.fat), snf: r3(a.snf + sign * b.snf) });
export const hasValue = (a: Amount) => Math.abs(a.qty) > 0.0005 || Math.abs(a.fat) > 0.0005 || Math.abs(a.snf) > 0.0005;

const RECEIPTS: Record<string, [string, number]> = {
  BMC_RECEIPT: ['BMC milk', 10], RECEIPT: ['Received / purchase', 20], SEPARATION_OUTPUT: ['From separation', 30],
  PRODUCTION_OUTPUT: ['Production', 40], PACKING_OUTPUT: ['Packed', 50],
};
const DISPOSALS: Record<string, [string, number]> = {
  SEPARATION_MILK_OUT: ['To separation', 30], PACKING_MILK_OUT: ['To packing', 40], DISPATCH: ['Marketing despatch', 50],
  DAIRY_TRANSFER: ['To other dairy', 60], LAB_SAMPLE: ['Lab sample', 90], LAB_SAMPLE_OUT: ['Lab sample', 90], CONSUMABLE_USED: ['Used in packing', 95],
};

/** The head of one movement. `made` is the product a batch issue went into; the sign only places types not listed here. */
export function headOf(type: string, made: string | undefined, signedQty: number): Head {
  const head = (side: Head['side'], label: string, rank: number): Head => ({ key: `${side}:${label}`, label, side, rank });
  if (type === 'ISSUE_TO_PRODUCTION') return head('disposal', `To ${made || 'production'}`, 10);
  // process entries pass the process name as `made`
  if (type === 'CONVERSION_OUT') return head('disposal', `To ${made || 'process'}`, 15);
  if (type === 'CONVERSION_IN') return head('receipt', `${made || 'Process'} output`, 45);
  if (RECEIPTS[type]) return head('receipt', ...RECEIPTS[type]);
  if (DISPOSALS[type]) return head('disposal', ...DISPOSALS[type]);
  const entry = STOCK_ENTRY_TYPES[type];
  if (entry?.group === 'return') return head('receipt', entry.label, 60);
  if (entry) return entry.group === 'despatch' ? head('disposal', `Despatch: ${entry.label}`, 70) : head('disposal', entry.label, 80);
  return head(signedQty < 0 ? 'disposal' : 'receipt', type.replace(/_/g, ' ').toLowerCase(), 99);
}

/** A product is counted in its own unit: Lit, Nos or KG. */
export function amountOf(unit: string, r: RegisterRaw): Amount {
  const u = unit.toLowerCase();
  // counted items (pouches, crates) carry no fat or SNF here: that milk left the stock at packing (as in the Solid Balance)
  if (u === 'nos') return { qty: Number(r.qty_nos ?? 0), fat: 0, snf: 0 };
  return { qty: Number((u === 'l' ? r.qty_l : r.qty_kg) ?? 0), fat: Number(r.kg_fat), snf: Number(r.kg_snf) };
}

/**
 * One product's register from `from` to `to`, a line for every date. `rows` are that product's ledger rows up to `to`.
 * A typed opening is part of the opening stock of its day, never a receipt. A physical count difference is the
 * gain (+) or loss (-), never a receipt or disposal.
 */
export function productRegister(rows: RegisterRaw[], unit: string, from: string, to: string, made: Map<number, string>): Register {
  const heads = new Map<string, Head>();
  const moved = new Map<string, RegisterRaw[]>();
  let before = zero();
  for (const r of rows) {
    if (r.entry_date > to) continue;
    if (r.entry_date < from) before = add(before, amountOf(unit, r));
    else moved.set(r.entry_date, [...(moved.get(r.entry_date) ?? []), r]);
  }
  const days: RegisterLine[] = [];
  const total: RegisterLine = { date: '', opening: before, values: {}, received: zero(), disposed: zero(), gain: zero(), closing: before };
  let stock = before;
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const line: RegisterLine = { date, opening: stock, values: {}, received: zero(), disposed: zero(), gain: zero(), closing: zero() };
    for (const r of moved.get(date) ?? []) {
      const a = amountOf(unit, r);
      if (r.movement_type === 'OPENING') { line.opening = add(line.opening, a); total.opening = add(total.opening, a); continue; }
      if (r.movement_type === 'PHYSICAL_ADJUSTMENT') { line.gain = add(line.gain, a); total.gain = add(total.gain, a); continue; }
      const head = headOf(r.movement_type, r.movement_type.startsWith('CONVERSION_') ? r.note ?? undefined : made.get(Number(r.doc_id)), a.qty || Number(r.qty_kg));
      heads.set(head.key, head);
      const sign = head.side === 'receipt' ? 1 : -1;
      line.values[head.key] = add(line.values[head.key] ?? zero(), a, sign);
      total.values[head.key] = add(total.values[head.key] ?? zero(), a, sign);
      if (head.side === 'receipt') { line.received = add(line.received, a); total.received = add(total.received, a); }
      else { line.disposed = add(line.disposed, a, -1); total.disposed = add(total.disposed, a, -1); }
    }
    line.closing = add(add(add(line.opening, line.received), line.disposed, -1), line.gain);
    stock = line.closing;
    days.push(line);
  }
  total.closing = stock;
  const order = (a: Head, b: Head) => (a.side === b.side ? a.rank - b.rank || a.label.localeCompare(b.label) : a.side === 'receipt' ? -1 : 1);
  return { heads: [...heads.values()].sort(order), days, total };
}

export interface StatementRow { key: string; product: string; particulars: string; kind: 'product' | 'line' | 'total'; amount: Amount | null }

/** The receipt and disposal statement of every product that had stock or movement in the period. */
export function periodStatement(products: Array<{ id: number; name: string; unit: string }>, rows: RegisterRaw[], from: string, to: string, made: Map<number, string>): StatementRow[] {
  const out: StatementRow[] = [];
  for (const p of products) {
    const reg = productRegister(rows.filter((r) => Number(r.product_id) === p.id), p.unit, from, to, made);
    const t = reg.total;
    if (![t.opening, t.received, t.disposed, t.gain, t.closing].some(hasValue)) continue;
    const u = p.unit.toLowerCase();
    const name = `${p.name} (${u === 'l' ? 'Lit' : u === 'nos' ? 'Nos' : 'KG'})`;
    const push = (particulars: string, amount: Amount | null, kind: StatementRow['kind'] = 'line') => out.push({ key: `${p.id}:${out.length}`, product: name, particulars, kind, amount });
    push(name, null, 'product');
    push('Opening stock', t.opening);
    for (const h of reg.heads.filter((x) => x.side === 'receipt')) push(`Receipt: ${h.label}`, t.values[h.key]);
    push('Total (opening + receipts)', add(t.opening, t.received), 'total');
    for (const h of reg.heads.filter((x) => x.side === 'disposal')) push(`Disposal: ${h.label}`, t.values[h.key]);
    push('Total disposals', t.disposed, 'total');
    push('Gain (+) / loss (-) on count', t.gain);
    push('Closing stock', t.closing, 'total');
  }
  return out;
}

const MEASURES: Array<[keyof Amount, string]> = [['qty', 'Quantity'], ['fat', 'Fat KG'], ['snf', 'SNF KG']];
const bold = (row: ExcelJS.Row) => { row.font = { bold: true }; };

/** One sheet each for quantity, fat and SNF, laid out as the register on screen. */
export async function buildRegisterSheets(product: string, reg: Register, from: string, to: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const receipts = reg.heads.filter((h) => h.side === 'receipt');
  const disposals = reg.heads.filter((h) => h.side === 'disposal');
  for (const [field, title] of MEASURES) {
    const ws = wb.addWorksheet(title);
    bold(ws.addRow([`${product} register - ${title} - ${ddmmyyyy(from)} to ${ddmmyyyy(to)}`]));
    bold(ws.addRow(['Date', 'Opening', ...receipts.map((h) => h.label), 'Total', ...disposals.map((h) => h.label), 'Total disposals', 'Gain / loss', 'Closing']));
    const cells = (l: RegisterLine) => [
      l.opening[field], ...receipts.map((h) => l.values[h.key]?.[field] ?? 0), r3(l.opening[field] + l.received[field]),
      ...disposals.map((h) => l.values[h.key]?.[field] ?? 0), l.disposed[field], l.gain[field], l.closing[field],
    ];
    for (const d of reg.days) ws.addRow([ddmmyyyy(d.date), ...cells(d)]);
    bold(ws.addRow(['Total', ...cells(reg.total)]));
    ws.columns.forEach((c, i) => { c.width = i ? 16 : 12; if (i) c.numFmt = '#,##0.00'; });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function addStatementSheet(wb: ExcelJS.Workbook, rows: StatementRow[], from: string, to: string): void {
  const ws = wb.addWorksheet('Statement');
  bold(ws.addRow([`Receipt and disposal statement - ${ddmmyyyy(from)} to ${ddmmyyyy(to)}`]));
  bold(ws.addRow(['Particulars', 'Quantity', 'Fat KG', 'SNF KG']));
  for (const r of rows) {
    const row = ws.addRow(r.amount ? [r.particulars, r.amount.qty, r.amount.fat, r.amount.snf] : [r.particulars]);
    if (r.kind !== 'line') bold(row);
  }
  ws.columns.forEach((c, i) => { c.width = i ? 16 : 42; if (i) c.numFmt = '#,##0.00'; });
}

export async function buildStatementWorkbook(rows: StatementRow[], from: string, to: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  addStatementSheet(wb, rows, from, to);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
