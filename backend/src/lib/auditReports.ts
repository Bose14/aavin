/**
 * Year-end audit abstracts of one dairy unit, month by month, from what is already recorded: the milk receipt abstract
 * (Milk ACK), BMC-wise loss (audit formats 8 and 9), milk to cream (Separation) and despatch against acknowledgement
 * (Transfer to Other Dairy). Nothing is typed
 * for them. Pure functions; `auditStore.ts` reads the rows.
 */
import ExcelJS from 'exceljs';
import { specificGravity } from './milkAck';
import { ddmmyyyy, r2, r3 } from './common';
import { addStatementSheet, type StatementRow } from './productRegister';

export interface Milk { l: number; kg_fat: number; kg_snf: number }
const zero = (): Milk => ({ l: 0, kg_fat: 0, kg_snf: 0 });
const add = (a: Milk, b: Milk): Milk => ({ l: a.l + b.l, kg_fat: a.kg_fat + b.kg_fat, kg_snf: a.kg_snf + b.kg_snf });
const round = (m: Milk): Milk => ({ l: r3(m.l), kg_fat: r3(m.kg_fat), kg_snf: r3(m.kg_snf) });
const sum = (list: Milk[]) => round(list.reduce(add, zero()));

/** A financial year, April to March, never past today. `year` is the year it starts in. */
export function financialYear(year: number, today: string): { from: string; to: string } {
  const from = `${year}-04-01`;
  const end = `${year + 1}-03-31`;
  return { from, to: end < today ? end : today };
}

export interface ReceiptIn { date: string; kind: string; name: string; is_total: boolean; acked: boolean; qty: number; kg: number; kg_fat: number; kg_snf: number }
export interface ReceiptRow extends Milk { month: string; source: string; kg: number }

/** Milk received from each BMC per month, on the DMR / invoice quantity of the acknowledged loads (the basis of the stock). */
export function receiptAbstract(rows: ReceiptIn[]): { rows: ReceiptRow[]; total: Milk & { kg: number } } {
  const by = new Map<string, ReceiptRow>();
  for (const r of rows) {
    if (r.is_total || r.kind !== 'BMC' || !r.acked || !(r.qty > 0)) continue;
    const month = r.date.slice(0, 7);
    const key = `${month}|${r.name}`;
    const d = by.get(key) ?? { month, source: r.name, kg: 0, ...zero() };
    d.l += r.qty; d.kg += r.kg; d.kg_fat += r.kg_fat; d.kg_snf += r.kg_snf;
    by.set(key, d);
  }
  const list = [...by.values()].sort((a, b) => a.month.localeCompare(b.month) || a.source.localeCompare(b.source));
  return {
    rows: list.map((d) => ({ month: d.month, source: d.source, kg: r3(d.kg), ...round(d) })),
    total: { kg: r3(list.reduce((a, d) => a + d.kg, 0)), ...sum(list) },
  };
}

export interface LossIn extends ReceiptIn { code: number | null; dest?: string; ack_qty: number | null; ack_kg_fat: number | null; ack_kg_snf: number | null }
export interface LossSide { qty: number; kg_fat: number; kg_snf: number }
export interface LossRow {
  code: number | null; name: string; loads: number; sent: LossSide; received: LossSide; difference: LossSide;
  /** difference as % of what was sent, over the acknowledged loads */
  pct: { qty: number | null; kg_fat: number | null; kg_snf: number | null };
}

/** One line per BMC/CC for the year: milk sent on its invoices against milk acknowledged, on acknowledged loads only. */
export function lossAbstract(rows: LossIn[]): { rows: LossRow[]; total: LossRow } {
  interface Acc { code: number | null; name: string; loads: number; sent: LossSide; received: LossSide }
  const side = (): LossSide => ({ qty: 0, kg_fat: 0, kg_snf: 0 });
  const by = new Map<string, Acc>();
  const total: Acc = { code: null, name: 'TOTAL', loads: 0, sent: side(), received: side() };
  for (const r of rows) {
    if (r.is_total || !r.acked || r.ack_qty == null) continue;
    const name = r.name || (r.kind === 'CC' ? `DAIRY TO DAIRY - ${r.dest ?? ''}` : '');
    const key = `${r.code ?? ''}|${name}`;
    const a = by.get(key) ?? { code: r.code, name, loads: 0, sent: side(), received: side() };
    by.set(key, a);
    for (const t of [a, total]) {
      t.loads += 1;
      t.sent.qty += r.qty; t.sent.kg_fat += r.kg_fat; t.sent.kg_snf += r.kg_snf;
      t.received.qty += r.ack_qty; t.received.kg_fat += r.ack_kg_fat ?? 0; t.received.kg_snf += r.ack_kg_snf ?? 0;
    }
  }
  const done = (a: Acc): LossRow => {
    const each = <T>(of: (k: keyof LossSide) => T) => ({ qty: of('qty'), kg_fat: of('kg_fat'), kg_snf: of('kg_snf') });
    return {
      code: a.code, name: a.name, loads: a.loads, sent: each((k) => r3(a.sent[k])), received: each((k) => r3(a.received[k])),
      difference: each((k) => r3(a.received[k] - a.sent[k])), pct: each((k) => (a.sent[k] > 0 ? r2(((a.received[k] - a.sent[k]) / a.sent[k]) * 100) : null)),
    };
  };
  const list = [...by.values()].sort((a, b) => (a.code ?? 1e9) - (b.code ?? 1e9) || a.name.localeCompare(b.name));
  return { rows: list.map(done), total: done(total) };
}

export interface SeparationIn {
  entry_date: string; status: string; milk_l: number; milk_kg_fat: number; milk_kg_snf: number;
  cream_l: number; cream_kg_fat: number; cream_kg_snf: number; skim_l: number; skim_kg_fat: number; skim_kg_snf: number;
}
export interface SeparationRow { month: string; milk: Milk; cream: Milk; skim: Milk; fat_in_skim_pct: number }

/**
 * Milk to cream per month. Skim is what is left after the cream (it is not measured), so there is no conversion loss to
 * show; the fat left in the skim is given as a share of the milk's fat.
 */
export function separationAbstract(seps: SeparationIn[]): { rows: SeparationRow[]; total: Omit<SeparationRow, 'month'> } {
  const months = new Map<string, SeparationIn[]>();
  for (const s of seps) if (s.status === 'confirmed') months.set(s.entry_date.slice(0, 7), [...(months.get(s.entry_date.slice(0, 7)) ?? []), s]);
  const of = (list: SeparationIn[]) => {
    const part = (p: 'milk' | 'cream' | 'skim') => sum(list.map((s) => ({ l: Number(s[`${p}_l`]), kg_fat: Number(s[`${p}_kg_fat`]), kg_snf: Number(s[`${p}_kg_snf`]) })));
    const milk = part('milk');
    const skim = part('skim');
    return { milk, cream: part('cream'), skim, fat_in_skim_pct: milk.kg_fat > 0 ? r2((skim.kg_fat / milk.kg_fat) * 100) : 0 };
  };
  const rows = [...months.keys()].sort().map((month) => ({ month, ...of(months.get(month)!) }));
  return { rows, total: of([...months.values()].flat()) };
}

export interface TransferIn {
  transfer_date: string; status: string; unit: string; product_code: string; destination_name: string;
  sent_qty: number; sent_fat_pct: number | null; sent_snf_pct: number | null;
  received_qty: number | null; received_fat_pct: number | null; received_snf_pct: number | null;
}
export interface DespatchTotals {
  loads: number; sent: Milk; acked_loads: number; acked_sent: Milk; received: Milk; difference: Milk; rejected_loads: number; pending_loads: number;
}
export interface DespatchRow extends DespatchTotals { month: string; destination: string; product: string }

const milkOf = (l: number, fat: number | null, snf: number | null): Milk => {
  const kg = l * (fat && snf ? specificGravity(fat, snf) : 1);
  return { l, kg_fat: (kg * (fat ?? 0)) / 100, kg_snf: (kg * (snf ?? 0)) / 100 };
};

function despatchTotals(list: TransferIn[]): DespatchTotals {
  const acked = list.filter((t) => t.status === 'received' && t.received_qty != null);
  const sent = (t: TransferIn) => milkOf(Number(t.sent_qty), t.sent_fat_pct, t.sent_snf_pct);
  const ackedSent = sum(acked.map(sent));
  const received = sum(acked.map((t) => milkOf(Number(t.received_qty), t.received_fat_pct, t.received_snf_pct)));
  const rejected = list.filter((t) => t.status === 'rejected').length;
  return {
    loads: list.length, sent: sum(list.map(sent)), acked_loads: acked.length, acked_sent: ackedSent, received,
    difference: round({ l: received.l - ackedSent.l, kg_fat: received.kg_fat - ackedSent.kg_fat, kg_snf: received.kg_snf - ackedSent.kg_snf }),
    rejected_loads: rejected, pending_loads: list.length - acked.length - rejected,
  };
}

/** Milk sent to other dairies per month, destination and product. The difference is only over acknowledged loads. */
export function despatchAbstract(transfers: TransferIn[]): { rows: DespatchRow[]; total: DespatchTotals } {
  const milk = transfers.filter((t) => t.unit === 'L' && Number(t.sent_qty) > 0);
  const by = new Map<string, TransferIn[]>();
  for (const t of milk) {
    const key = [t.transfer_date.slice(0, 7), t.destination_name, t.product_code].join('|');
    by.set(key, [...(by.get(key) ?? []), t]);
  }
  const rows = [...by.keys()].sort().map((key) => {
    const [month, destination, product] = key.split('|');
    return { month, destination, product: product.replace(/_/g, ' '), ...despatchTotals(by.get(key)!) };
  });
  return { rows, total: despatchTotals(milk) };
}

export interface Audit {
  from: string; to: string;
  receipts: ReturnType<typeof receiptAbstract>; bmc_loss: ReturnType<typeof lossAbstract>; separation: ReturnType<typeof separationAbstract>; despatch: ReturnType<typeof despatchAbstract>;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** The audit pack: the three abstracts and the year's receipt and disposal statement, one sheet each. */
export async function buildAuditWorkbook(a: Audit, statement: StatementRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const period = `${ddmmyyyy(a.from)} to ${ddmmyyyy(a.to)}`;
  const sheet = (name: string, head: string[], rows: Array<Array<string | number>>, total: Array<string | number>) => {
    const ws = wb.addWorksheet(name);
    ws.addRow([`${name} - ${period}`]).font = { bold: true };
    ws.addRow(head).font = { bold: true };
    for (const r of rows) ws.addRow(r);
    ws.addRow(total).font = { bold: true };
    ws.columns.forEach((c, i) => { c.width = 18; if (i) c.numFmt = '#,##0.00'; });
  };
  const v = (m: Milk) => [m.l, m.kg_fat, m.kg_snf];
  const three = (p: string) => [`${p} Lit`, `${p} Fat KG`, `${p} SNF KG`];
  const side = (s: LossSide) => [s.qty, s.kg_fat, s.kg_snf];
  const loss = (r: LossRow) => [r.name, r.loads, ...side(r.sent), ...side(r.received), ...side(r.difference), r.pct.qty ?? '', r.pct.kg_fat ?? '', r.pct.kg_snf ?? ''];
  sheet('Milk receipt', ['Month', 'BMC', 'Lit', 'KG', 'Fat KG', 'SNF KG'],
    a.receipts.rows.map((r) => [monthLabel(r.month), r.source, r.l, r.kg, r.kg_fat, r.kg_snf]),
    ['Total', '', a.receipts.total.l, a.receipts.total.kg, a.receipts.total.kg_fat, a.receipts.total.kg_snf]);
  sheet('BMC-wise receipt and loss', ['Code', 'BMC / CC', 'Loads', ...three('Sent'), ...three('Received'), ...three('Difference'), 'Qty %', 'Fat %', 'SNF %'],
    a.bmc_loss.rows.map((r) => [r.code ?? '', ...loss(r)]),
    ['', ...loss(a.bmc_loss.total)]);
  sheet('Milk to cream', ['Month', ...three('Milk'), ...three('Cream'), ...three('Skim'), 'Fat left in skim %'],
    a.separation.rows.map((r) => [monthLabel(r.month), ...v(r.milk), ...v(r.cream), ...v(r.skim), r.fat_in_skim_pct]),
    ['Total', ...v(a.separation.total.milk), ...v(a.separation.total.cream), ...v(a.separation.total.skim), a.separation.total.fat_in_skim_pct]);
  const d = (t: DespatchTotals) => [t.loads, ...v(t.sent), t.acked_loads, ...v(t.received), ...v(t.difference), t.pending_loads, t.rejected_loads];
  sheet('Despatch and acknowledgement', ['Month', 'Destination', 'Product', 'Loads', ...three('Sent'), 'Acknowledged loads', ...three('Received'), ...three('Difference'), 'Pending loads', 'Rejected loads'],
    a.despatch.rows.map((r) => [monthLabel(r.month), r.destination, r.product, ...d(r)]),
    ['Total', '', '', ...d(a.despatch.total)]);
  addStatementSheet(wb, statement, a.from, a.to);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
