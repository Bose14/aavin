/**
 * The plant's daily "Milk Details & Disposal Account" sheet (MILK-REC-DIS), laid out cell for cell (columns A..AF).
 * Tank-wise stock, waiting tankers and curd pouches are typed for the report (`milkRecEntries.ts`). Pure functions;
 * the day's figures come from `milkRecStore.ts`.
 */
import { isShort, redFont } from './excelRed';
import ExcelJS from 'exceljs';
import { num, r2, r3 } from './common';
import { DEFAULT_NORMS } from './normDefs';

export type Group = 'DLT' | 'FCM' | 'STD';
export const GROUPS: Group[] = ['DLT', 'FCM', 'STD'];
/** One full crate holds 12 L of packed milk. */
export const CRATE_L = 12;
/** The pouch variants: the sheet's four, then others the app knows (shown only when they have a figure). */
export const VARIANTS: Array<{ code: string; label: string; group: Group; packL: number; always?: boolean }> = [
  { code: 'DELITE_500', label: 'DLT-500', group: 'DLT', packL: 0.5, always: true },
  { code: 'FCM_1000', label: 'FCM-1000', group: 'FCM', packL: 1, always: true },
  { code: 'FCM_500', label: 'FCM-500', group: 'FCM', packL: 0.5, always: true },
  { code: 'STD_200', label: 'STD200', group: 'STD', packL: 0.2, always: true },
  { code: 'FCM_200', label: 'FCM-200', group: 'FCM', packL: 0.2 },
  { code: 'STD_500', label: 'STD500', group: 'STD', packL: 0.5 },
];
/** Bulk stock lines of the "MCR STK" table, with the products counted in each. */
export const BULK_LINES: Array<{ label: string; codes: string[]; group?: Group }> = [
  { label: 'WM', codes: ['WHOLE_MILK', 'MILK_2', 'MILK_3'] },
  { label: 'SSM', codes: ['SKIM_MILK'] },
  { label: 'CREAM', codes: ['CREAM'] },
  { label: 'DLT', codes: ['DELITE', 'DELITE_MKG'], group: 'DLT' },
  { label: 'FCM', codes: ['FCM', 'FCM_MKG'], group: 'FCM' },
  { label: 'STD', codes: ['STD', 'STD_MKG'], group: 'STD' },
  { label: 'RINCE/R.CON/PM', codes: ['RSM'] },
  { label: 'CMST', codes: [] },
  { label: 'PCMST', codes: [] },
  { label: 'WAITING TANKERS', codes: [] },
];
export const TANKS = ['RMST-1', 'RMST-2', 'PMST-1', 'PMST-2', 'PMST-3', 'PMST-4', 'HMST-1', 'HMST-2', 'HMST-3', 'CMST', 'PCMST', 'R.CON', 'RINSE', 'PCST'];
/** Lines the sheet keeps for tankers still waiting to unload. */
export const WAITING_SLOTS = 3;
export interface MilkRecEntries {
  tanks: Record<string, { qty: number; type: string }>;
  waiting: Array<{ tanker: string; inv_no: string; qty: number }>;
  curd_100: number; curd_500: number;
  to_nd: number; to_snr: number;
}

const text = (v: unknown) => String(v ?? '').trim().slice(0, 40);
const amount = (v: unknown, label: string) => {
  const n = num(v);
  if (n < 0) throw new RangeError(`${label} cannot be negative.`);
  return n;
};

/** The typed figures, cleaned: unknown tanks and empty lines are dropped. */
export function parseEntries(body: Record<string, unknown>): MilkRecEntries {
  const tanks = (body.tanks ?? {}) as Record<string, Record<string, unknown>>;
  const waiting = Array.isArray(body.waiting) ? (body.waiting as Array<Record<string, unknown>>) : [];
  return {
    tanks: Object.fromEntries(TANKS.map((t) => [t, { qty: amount(tanks[t]?.qty, t), type: text(tanks[t]?.type) }] as const).filter(([, x]) => x.qty || x.type)),
    waiting: waiting.map((w) => ({ tanker: text(w.tanker), inv_no: text(w.inv_no), qty: amount(w.qty, 'Waiting tanker quantity') }))
      .filter((w) => w.tanker || w.inv_no || w.qty).slice(0, WAITING_SLOTS),
    curd_100: Math.round(amount(body.curd_100, 'Curd 100g')),
    curd_500: Math.round(amount(body.curd_500, 'Curd 500g')),
    to_nd: amount(body.to_nd, 'BMCs to ND-RCM'),
    to_snr: amount(body.to_snr, 'BMCs to SNR-RCM'),
  };
}

export interface Tanker { tanker: string; inv_no: string; qty: number; fat: number; snf: number; dest: string }
/** Pouches and litres: of one variant in one shift. */
export interface Sale { pouches: number; l: number }
export interface Part { l: number; fat: number; snf: number }
export interface MilkRecInput {
  date: string;
  /** kg per litre of curd milk for the back-calculation (a norm of the dairy; 1.03 as standard) */
  curd_density?: number;
  union: string;
  receipts: Tanker[];
  despatch: Tanker[];
  /** Tankers sent straight from the BMCs to another union. */
  direct: Tanker[];
  /** Litres sent on the invoices of the day's tankers. */
  dmr_qty: number;
  bmc_cb: number;
  /** Book opening and closing litres, and the day-close count where there is one, per BULK_LINES entry. */
  bulk: Array<{ opening: number; closing: number; counted: number | null }>;
  /** Packed stock in pouches, per variant code. */
  packed: Record<string, { opening: number; closing: number }>;
  sales: Record<string, { morning: Sale; evening: Sale }>;
  /** Per group: silo tank stock at the start of the day, milk used for curd, leaked milk pumped back and sachet returns (litres). */
  account: Record<Group, { silo_ob: number; to_curd: number; leaky: number; returned: number }>;
  entries: MilkRecEntries;
  used: { curd: number; khoa: number; cup_curd: number; process?: number };
  curd_kg: number;
  butter_kg: number;
  smp_kg: number;
  separation: { milk: Part; cream: Part; skim: Part };
}

export type CellValue = string | number | null;
export interface Cell { v: CellValue; f?: string; bold?: boolean; red?: boolean }
/** A part of the sheet shown as its own table on screen: the rows and columns it covers. */
export interface Block { title: string; from: number; to: number; cols: string[] }
export interface MilkRec { title: string; date: string; rows: number; cells: Record<string, Cell>; blocks: Block[]; counted: boolean }

export const COLS = Array.from({ length: 32 }, (_, i) => (i < 26 ? String.fromCharCode(65 + i) : `A${String.fromCharCode(39 + i)}`));
const range = (a: string, b: string) => COLS.slice(COLS.indexOf(a), COLS.indexOf(b) + 1);
const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
export const longDate = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;

const total = (values: number[]) => r3(values.reduce((a, v) => a + v, 0));

export function buildMilkRec(i: MilkRecInput): MilkRec {
  const cells: Record<string, Cell> = {};
  const set = (at: string, v: CellValue, f?: string, bold?: boolean) => { cells[at] = { v, ...(f ? { f } : {}), ...(bold ? { bold } : {}) }; };
  const head = (row: number, from: string, labels: string[]) => labels.forEach((l, n) => set(`${COLS[COLS.indexOf(from) + n]}${row}`, l, undefined, true));
  /** Sum of a column's rows, written as a formula. */
  const sum = (at: string, col: string, a: number, b: number, values: number[]) => set(at, total(values), `SUM(${col}${a}:${col}${b})`, true);
  const variants = VARIANTS.filter((v) => v.always || (i.packed[v.code]?.opening ?? 0) !== 0 || (i.packed[v.code]?.closing ?? 0) !== 0 || i.sales[v.code]);

  // the tanker list has eleven lines on the sheet; more tankers push the lower part of the sheet down
  const extra = Math.max(0, i.receipts.length - 11);
  const at = (row: number) => (row >= 17 ? row + extra : row);

  set('A1', `${i.union} UNION MILK DETAILS & DISPOSAL ACCOUNT`, undefined, true);
  set('A2', `Date: ${longDate(i.date)}`, undefined, true);
  set('M2', 'Daily Operational & Stock Reconciliation Report');
  head(4, 'A', ['UNION MILK SUMMARY']);
  head(4, 'F', ['TANKER MILK RECEIPTS']);
  head(4, 'N', ['SILO POSITION & DAIRY STOCK']);
  head(4, 'R', ['MILK SALES BREAKDOWN']);
  head(4, 'AA', ['MILK DISPOSAL ACCOUNT RECONCILIATION']);
  head(4, 'AF', ['REMARKS']);

  // ---- tanker receipts ----
  head(5, 'F', ['S.NO', 'TANKER NO', 'INV. NO', 'QTY (L)', 'FAT%', 'SNF%', 'DESTI']);
  const tankerRow = (row: number, n: number, t: Tanker) => {
    [n, t.tanker, t.inv_no, r3(t.qty), r2(t.fat), r2(t.snf), t.dest].forEach((v, c) => set(`${COLS[5 + c]}${row}`, v));
  };
  i.receipts.forEach((t, n) => tankerRow(6 + n, n + 1, t));
  const receiptEnd = at(17);
  sum(`I${receiptEnd}`, 'I', 6, receiptEnd - 1, i.receipts.map((t) => t.qty));
  const received = cells[`I${receiptEnd}`].v as number;

  // ---- tanker despatch ----
  const dHead = at(21);
  head(dHead, 'F', ['TANKER MILK DISPATCH']);
  head(dHead + 1, 'F', ['S.NO', 'TANKER NO', 'INV. NO', 'QTY (L)', 'FAT%', 'SNF%', 'DESTI']);
  i.despatch.forEach((t, n) => tankerRow(dHead + 2 + n, n + 1, t));
  const dTotal = dHead + 2 + Math.max(3, i.despatch.length);
  set(`F${dTotal}`, 'TOTAL', undefined, true);
  sum(`I${dTotal}`, 'I', dHead + 2, dTotal - 1, i.despatch.map((t) => t.qty));
  const sent = cells[`I${dTotal}`].v as number;

  // ---- sales, by variant and shift ----
  const crates = (l: number) => Math.floor(l / CRATE_L + 1e-9);
  const saleHead = (row: number) => head(row, 'R', ['MILK VARIANT', 'MORNING (T)', 'EVENING (T)', 'TOTAL', 'MORNING (L)', 'EVENING (L)', ' (L)', 'TOTAL LITRES']);
  /** One block of crates (morning and evening), loose litres and total, from row `first`. */
  const crateBlock = (first: number, rows: Array<{ label: string; morning: number; evening: number; loose: number }>) => {
    const last = first + rows.length - 1;
    rows.forEach((x, n) => {
      const r = first + n;
      set(`R${r}`, x.label);
      set(`S${r}`, x.morning); set(`T${r}`, x.evening); set(`U${r}`, x.morning + x.evening, `S${r}+T${r}`);
      set(`V${r}`, x.morning * CRATE_L, `S${r}*${CRATE_L}`); set(`W${r}`, x.evening * CRATE_L, `T${r}*${CRATE_L}`);
      set(`X${r}`, r3(x.loose));
      set(`Y${r}`, r3((x.morning + x.evening) * CRATE_L + x.loose), `V${r}+W${r}+X${r}`);
    });
    set(`R${last + 1}`, 'TOTAL', undefined, true);
    for (const col of range('S', 'Y')) sum(`${col}${last + 1}`, col, first, last, rows.map((_, n) => Number(cells[`${col}${first + n}`].v)));
  };
  const saleRows = variants.map((v) => {
    const s = i.sales[v.code] ?? { morning: { pouches: 0, l: 0 }, evening: { pouches: 0, l: 0 } };
    const m = crates(s.morning.l);
    const e = crates(s.evening.l);
    return { v, label: v.label, morning: m, evening: e, loose: r3(s.morning.l + s.evening.l - (m + e) * CRATE_L) };
  });
  saleHead(5);
  crateBlock(6, saleRows);

  // ---- packed stock at the close of the day ----
  const stockRows = variants.map((v) => {
    const l = (i.packed[v.code]?.closing ?? 0) * v.packL;
    const full = crates(l);
    return { v, label: v.label, morning: 0, evening: full, loose: r3(l - full * CRATE_L) };
  });
  const sHead = Math.max(13, 8 + saleRows.length);
  head(sHead, 'R', ['MILK STOCK BREAKDOWN']);
  saleHead(sHead + 1);
  crateBlock(sHead + 2, stockRows);

  // ---- loose packets of the closing stock ----
  head(at(20), 'AA', ['MILK VARIANT', 'PKT', 'LTS']);
  stockRows.forEach((x, n) => {
    const r = at(21) + n;
    set(`AA${r}`, x.label); set(`AB${r}`, Math.round(x.loose / x.v.packL)); set(`AC${r}`, x.loose);
  });
  sum(`AC${at(21) + stockRows.length}`, 'AC', at(21), at(21) + stockRows.length - 1, stockRows.map((x) => x.loose));

  // ---- butter, SMP and curd ----
  const pHead = Math.max(at(23), sHead + stockRows.length + 4);
  head(pHead, 'R', ['VARIANT', 'BAG/BOX(KG)', 'WT(KG)', 'USAGE(KG)']);
  [['BUTTER', i.butter_kg, 20], ['SMP', i.smp_kg, 25]].forEach(([label, kg, wt], n) => {
    const r = pHead + 1 + n;
    set(`R${r}`, label); set(`S${r}`, r2(Number(kg) / Number(wt))); set(`T${r}`, wt); set(`U${r}`, r3(Number(kg)), `S${r}*T${r}`);
  });
  const cHead = pHead + 6;
  head(cHead, 'R', ['SACHET PRODUCTION (Nos & Kg)']);
  head(cHead, 'V', ['CURD MILK PRODUCTION / BACK-CALCULATION']);
  head(cHead + 1, 'R', ['Prod 100g', 'Prod 500g', 'Total Prod (Nos)', 'Total Prod (Kg)', 'Back-Calc Milk (Kg)', 'Back-Calc Milk (Ltrs)']);
  const { curd_100: c100, curd_500: c500 } = i.entries;
  const pouchKg = r3(c100 * 0.1 + c500 * 0.5);
  // the milk used is the curd batches' figure, else the weight of the pouches typed
  const curdKg = r3(i.curd_kg || pouchKg);
  const cRow = cHead + 2;
  set(`R${cRow}`, c100); set(`S${cRow}`, c500); set(`T${cRow}`, c100 + c500, `R${cRow}+S${cRow}`);
  set(`U${cRow}`, pouchKg, `R${cRow}*0.1+S${cRow}*0.5`);
  set(`V${cRow}`, curdKg); const curdDensity = i.curd_density ?? DEFAULT_NORMS.milkrec_curd_density;
  set(`W${cRow}`, r3(curdKg / curdDensity), `V${cRow}/${curdDensity}`);

  // ---- disposal account of the pouch milks ----
  head(5, 'AA', ['PARTICULARS', 'DLT MILK (L)', 'FC MILK (L)', 'STD MILK (L)', 'TOTAL (L)']);
  const gcol: Record<Group, string> = { DLT: 'AB', FCM: 'AC', STD: 'AD' };
  const ofGroup = (g: Group, f: (code: string, packL: number) => number) => total(variants.filter((v) => v.group === g).map((v) => f(v.code, v.packL)));
  const line = (row: number, label: string, f: (g: Group) => number, formula?: (col: string) => string, bold?: boolean) => {
    set(`AA${row}`, label, undefined, bold);
    for (const g of GROUPS) set(`${gcol[g]}${row}`, r3(f(g)), formula?.(gcol[g]), bold);
    set(`AE${row}`, total(GROUPS.map((g) => f(g))), `SUM(AB${row}:AD${row})`, true);
  };
  const obMcr = (g: Group) => ofGroup(g, (c, p) => (i.packed[c]?.opening ?? 0) * p);
  const cbMcr = (g: Group) => ofGroup(g, (c, p) => (i.packed[c]?.closing ?? 0) * p);
  const morning = (g: Group) => ofGroup(g, (c) => i.sales[c]?.morning.l ?? 0);
  const evening = (g: Group) => ofGroup(g, (c) => i.sales[c]?.evening.l ?? 0);
  const available = (g: Group) => obMcr(g) + i.account[g].silo_ob;
  const disposed = (g: Group) => morning(g) + evening(g) + i.account[g].to_curd;
  const closingTotal = (g: Group) => cbMcr(g) + i.account[g].leaky + i.account[g].returned;
  line(6, 'O/B-MCR', obMcr);
  line(7, 'O/B-SILO', (g) => i.account[g].silo_ob);
  line(8, 'Total Available', available, (c) => `${c}6+${c}7`, true);
  line(9, 'To Marketing-M', morning);
  line(10, 'To Marketing-E', evening);
  line(11, 'To CURD', (g) => i.account[g].to_curd);
  line(12, 'Total Disposed', disposed, (c) => `SUM(${c}9:${c}11)`, true);
  line(13, 'C/B-MCR', cbMcr);
  line(14, 'LKY', (g) => i.account[g].leaky);
  line(15, 'RETURN', (g) => i.account[g].returned);
  line(16, 'Closing Total', closingTotal, (c) => `${c}13+${c}14+${c}15`, true);
  line(at(17), 'Grand Total Accounted', (g) => disposed(g) + closingTotal(g), (c) => `${c}12+${c}16`, true);
  line(at(18), 'VARIANCE / DIFF', (g) => disposed(g) + closingTotal(g) - available(g), (c) => `${c}${at(17)}-${c}8`, true);

  // ---- tank positions, as typed
  head(5, 'N', ['DAIRY STOCK', 'QTY (L)', 'MILK TYPE']);
  const tanks = i.entries.tanks;
  TANKS.forEach((t, n) => {
    const r = 6 + n;
    set(`N${r}`, t);
    if (tanks[t]) { set(`O${r}`, r3(tanks[t].qty)); set(`P${r}`, tanks[t].type); }
  });
  set(`N${at(20)}`, 'TOTAL', undefined, true);
  sum(`O${at(20)}`, 'O', 6, at(20) - 1, TANKS.map((t) => tanks[t]?.qty ?? 0));
  head(at(21), 'N', ['WAITING-TANKERS MILK']);
  head(at(21) + 1, 'N', ['TANKER NO', 'INV. NO', 'QTY (L)']);
  i.entries.waiting.forEach((w, n) => { const r = at(23) + n; set(`N${r}`, w.tanker); set(`O${r}`, w.inv_no); set(`P${r}`, r3(w.qty)); });
  set(`N${at(26)}`, 'TOTAL', undefined, true);
  sum(`P${at(26)}`, 'P', at(23), at(25), i.entries.waiting.map((w) => w.qty));
  const waitingQty = cells[`P${at(26)}`].v as number;
  /** Stock lines that come from the typed tanks, not from the ledger. */
  const typed: Record<string, number> = { CMST: tanks.CMST?.qty ?? 0, PCMST: tanks.PCMST?.qty ?? 0, 'WAITING TANKERS': waitingQty };

  // ---- stock at the close: silo (counted, else book) and packed ----
  const counted = i.bulk.some((b) => b.counted !== null);
  const sTop = at(21);
  set(`C${sTop}`, counted ? 'MCR STK' : 'MCR STK (BOOK)', undefined, true);
  set(`D${sTop}`, 'TOTAL', undefined, true);
  const first = at(22);
  BULK_LINES.forEach((b, n) => {
    const r = first + n;
    const silo = typed[b.label] ?? i.bulk[n].counted ?? i.bulk[n].closing;
    const mcr = b.group ? cbMcr(b.group) : 0;
    set(`A${r}`, b.label);
    set(`B${r}`, r3(silo)); set(`C${r}`, r3(mcr)); set(`D${r}`, r3(silo + mcr), `B${r}+C${r}`);
  });
  const last = first + BULK_LINES.length - 1;
  set(`A${last + 1}`, 'TOTAL-CB', undefined, true);
  for (const col of ['B', 'C', 'D']) sum(`${col}${last + 1}`, col, first, last, BULK_LINES.map((_, n) => Number(cells[`${col}${first + n}`].v)));
  const stockTotal = cells[`D${last + 1}`].v as number;

  // ---- union milk summary ----
  const opening = r3(i.bulk.reduce((a, b) => a + b.opening, 0) + GROUPS.reduce((a, g) => a + obMcr(g), 0));
  const sales = (g: Group) => morning(g) + evening(g);
  const summary = (row: number, label: string, v: number, f?: string, bold?: boolean) => { set(`A${row}`, label, undefined, bold); set(`B${row}`, r3(v), f, bold); };
  const bmcOut = i.entries.to_nd + i.entries.to_snr + sent;
  const disposals = bmcOut + GROUPS.reduce((a, g) => a + sales(g), 0) + i.used.curd + i.used.khoa + i.used.cup_curd;
  summary(5, 'OB-QTY', opening);
  summary(6, 'DMR/TANKER Receipt-QTY', received, `I${receiptEnd}`);
  summary(7, 'TOTAL-QTY', opening + received, 'B5+B6', true);
  set('E7', r3(opening + received), 'B7');
  summary(8, 'BMCs to ND-RCM', i.entries.to_nd);
  summary(9, 'BMCs to-SNR-RCM', i.entries.to_snr);
  summary(10, 'ND to SNR/CBE-SSM', sent, `I${dTotal}`);
  summary(11, 'Total Tanker Disposal', bmcOut, 'SUM(B8:B10)', true);
  summary(12, 'Sales - DLT', sales('DLT'), 'AB9+AB10');
  summary(13, 'Sales - FCM', sales('FCM'), 'AC9+AC10');
  summary(14, 'Sales - STD', sales('STD'), 'AD9+AD10');
  summary(15, 'Total Sales-QTY', GROUPS.reduce((a, g) => a + sales(g), 0), 'SUM(B12:B14)', true);
  summary(16, 'Products - CURD', i.used.curd);
  summary(at(17), i.used.process ? 'Products - KHOA & OTHERS' : 'Products - KHOA', i.used.khoa);
  summary(at(18), 'Products - CUP CURD', i.used.cup_curd);
  summary(at(19), 'Total Other Disposals', disposals, `B11+B15+B16+B${at(17)}+B${at(18)}`, true);
  summary(at(20), 'CB-QTY', opening + received - disposals, `B7-B${at(19)}`, true);
  summary(sTop, 'Nmkl Dairy', stockTotal, `D${last + 1}`, true);
  set(`E${sTop}`, r3(disposals + stockTotal), `B${at(19)}+B${sTop}`);
  // gain or loss means something only against a physical count
  if (counted) set(`E${first}`, r3(disposals + stockTotal - opening - received), `E${sTop}-E7`, true);
  if (counted && isShort(cells[`E${first}`].v)) cells[`E${first}`].red = true;

  // ---- separation account ----
  const sep = i.separation;
  const sRow = at(28);
  head(sRow, 'AA', ['SEPARATION ACCOUNT']);
  head(sRow + 1, 'AA', ['PARTICULARS', 'QTY (L)', 'FAT %', 'SNF %', 'FAT KG', 'SNF KG']);
  const part = (row: number, label: string, p: Part) => {
    set(`AA${row}`, label); set(`AB${row}`, r3(p.l)); set(`AC${row}`, r2(p.fat)); set(`AD${row}`, r2(p.snf));
    set(`AE${row}`, r2((p.l * p.fat) / 100), `ROUND(AB${row}*AC${row}/100,2)`);
    set(`AF${row}`, r2((p.l * p.snf) / 100), `ROUND(AB${row}*AD${row}/100,2)`);
  };
  part(sRow + 2, 'Milk Separated (RCM)', sep.milk);
  // the sheet keeps a line under the milk for a second separation; the day's figures are one total
  part(sRow + 4, 'Cream Obtained', sep.cream);
  part(sRow + 5, 'Skim Milk (SSM)', sep.skim);
  const out = sRow + 6;
  set(`AA${out}`, 'Total Output (Cream+SSM)', undefined, true);
  for (const col of ['AB', 'AE', 'AF']) sum(`${col}${out}`, col, sRow + 4, sRow + 5, [Number(cells[`${col}${sRow + 4}`].v), Number(cells[`${col}${sRow + 5}`].v)]);
  set(`AA${out + 1}`, 'Separation Diff / Loss', undefined, true);
  for (const col of ['AB', 'AE', 'AF']) set(`${col}${out + 1}`, r3(Number(cells[`${col}${out}`].v) - Number(cells[`${col}${sRow + 2}`].v)), `${col}${out}-${col}${sRow + 2}`, true);
  for (const col of ['AB', 'AE', 'AF']) if (isShort(cells[`${col}${out + 1}`].v)) cells[`${col}${out + 1}`].red = true;

  // ---- closing balances, direct despatch and the DMR difference ----
  const foot = last + 4;
  const wm = Number(cells[`D${first}`].v);
  set(`A${foot}`, 'NKL-CB'); set(`D${foot}`, wm, `D${first}`);
  set(`A${foot + 1}`, 'BMC-CB'); set(`D${foot + 1}`, r3(i.bmc_cb));
  set(`A${foot + 3}`, 'TOTAL-CB', undefined, true); sum(`D${foot + 3}`, 'D', foot, foot + 2, [wm, i.bmc_cb]);
  const dFirst = foot + 5;
  const direct = i.direct.length ? i.direct : [{ tanker: '', inv_no: '', qty: 0, fat: 0, snf: 0, dest: 'SNR' }];
  direct.forEach((t, n) => { set(`A${dFirst + n}`, `${t.dest || 'SNR'}-DISPOSAL-RCM`); set(`D${dFirst + n}`, r3(t.qty)); });
  const dEnd = dFirst + direct.length;
  set(`A${dEnd}`, 'TOTAL', undefined, true); sum(`D${dEnd}`, 'D', dFirst, dEnd - 1, direct.map((t) => t.qty));
  const directQty = cells[`D${dEnd}`].v as number;
  set(`A${dEnd + 2}`, 'NKL-DISPOSAL'); set(`D${dEnd + 2}`, received, `I${receiptEnd}`);
  set(`A${dEnd + 3}`, 'TOTAL', undefined, true); set(`D${dEnd + 3}`, r3(directQty + received), `D${dEnd}+D${dEnd + 2}`, true);
  set(`A${dEnd + 5}`, 'DMR QTY'); set(`D${dEnd + 5}`, r3(i.dmr_qty));
  set(`A${dEnd + 6}`, 'DIFF', undefined, true); set(`D${dEnd + 6}`, r3(directQty + received - i.dmr_qty), `D${dEnd + 3}-D${dEnd + 5}`, true);

  const rows = Math.max(dEnd + 6, out + 1);
  const blocks: Block[] = [
    { title: 'UNION MILK SUMMARY', from: 5, to: at(20), cols: ['A', 'B'] },
    { title: 'TANKER MILK RECEIPTS', from: 5, to: receiptEnd, cols: range('F', 'L') },
    { title: 'TANKER MILK DISPATCH', from: dHead + 1, to: dTotal, cols: range('F', 'L') },
    { title: 'STOCK AT CLOSE (L)', from: sTop, to: last + 1, cols: range('A', 'E') },
    { title: 'MILK SALES BREAKDOWN', from: 5, to: 6 + saleRows.length, cols: range('R', 'Y') },
    { title: 'MILK STOCK BREAKDOWN', from: sHead + 1, to: sHead + 2 + stockRows.length, cols: range('R', 'Y') },
    { title: 'MILK DISPOSAL ACCOUNT RECONCILIATION', from: 5, to: at(18), cols: range('AA', 'AE') },
    { title: 'LOOSE PACKETS', from: at(20), to: at(21) + stockRows.length, cols: range('AA', 'AC') },
    { title: 'BUTTER & SMP STOCK', from: pHead, to: pHead + 2, cols: range('R', 'U') },
    { title: 'SACHET & CURD PRODUCTION', from: cHead + 1, to: cHead + 2, cols: range('R', 'W') },
    { title: 'SEPARATION ACCOUNT', from: sRow + 1, to: out + 1, cols: range('AA', 'AF') },
    { title: 'SILO POSITION & DAIRY STOCK', from: 5, to: at(20), cols: range('N', 'P') },
    { title: 'CLOSING BALANCE & DISPOSAL', from: foot, to: dEnd + 6, cols: ['A', 'D'] },
  ];
  return { title: String(cells.A1.v), date: i.date, rows, cells, blocks, counted };
}

const WIDTHS = [24, 11, 9, 11, 11, 6, 13, 9, 10, 7, 7, 7, 4, 11, 9, 9, 4, 14, 12, 12, 11, 12, 12, 7, 12, 4, 23, 11, 10, 11, 10, 13];
const MERGES = ['A1:AF1', 'A4:D4', 'F4:L4', 'N4:P4', 'R4:Y4', 'AA4:AE4'];

export async function buildMilkRecWorkbook(r: MilkRec): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(r.date.split('-').reverse().join('-'), { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1, margins: { left: 0.2, right: 0.2, top: 0.3, bottom: 0.3, header: 0, footer: 0 } } });
  WIDTHS.forEach((w, n) => { ws.getColumn(n + 1).width = w; });
  const thin = { style: 'thin' as const };
  const border = { top: thin, bottom: thin, left: thin, right: thin };
  // every table of the sheet is ruled, including its empty lines
  for (const b of r.blocks) for (let row = b.from; row <= b.to; row++) for (const col of b.cols) ws.getCell(`${col}${row}`).border = border;
  for (const [at, c] of Object.entries(r.cells)) {
    const cell = ws.getCell(at);
    cell.value = c.f ? { formula: c.f, result: c.v ?? 0 } : c.v;
    cell.font = { name: 'Calibri', size: at === 'A1' ? 16 : 10, bold: !!c.bold };
    if (typeof c.v === 'number' && !Number.isInteger(c.v)) cell.numFmt = '0.00';
    if (c.red) redFont(cell);
  }
  for (const m of MERGES) ws.mergeCells(m);
  for (const a of ['A1', 'A4', 'F4', 'N4', 'R4', 'AA4']) ws.getCell(a).alignment = { horizontal: 'center' };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
