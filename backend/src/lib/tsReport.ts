/**
 * The plant's TS sheet (daily milk solid balance), in the sheet's own layout. As on the sheet, every figure comes
 * from the STG blocks; the sales lines are worked again at their fixed fat and SNF with the unrounded SP.G.
 * The sheet left the curd lines empty, which showed the curd as loss: here they take the curd that was made. Pure functions.
 */
import { beyondNorm, redFont } from './excelRed';
import ExcelJS from 'exceljs';
import { ddmmyyyy, r3 } from './common';
import { STOCK_ENTRY_TYPES } from './stockEntryTypes';
import type { StgLine, StgSection } from './stg';
import { DEFAULT_NORMS, type StgNorms } from './normDefs';

export interface TsCells { l: number | null; kg: number | null; fat: number | null; snf: number | null; sg: number | null; kg_fat: number | null; kg_snf: number | null }
export type TsKind = 'line' | 'head' | 'total' | 'grand' | 'loss' | 'pct' | 'norm' | 'blank';
export interface TsSide extends TsCells { sno: number | null; label: string; kind: TsKind }
export interface TsRow { left: TsSide; right: TsSide }

const KEYS = ['l', 'kg', 'fat', 'snf', 'sg', 'kg_fat', 'kg_snf'] as const;
const EMPTY: TsCells = { l: null, kg: null, fat: null, snf: null, sg: null, kg_fat: null, kg_snf: null };
const side = (kind: TsKind, label = '', cells: Partial<TsCells> = {}, sno: number | null = null): TsSide => ({ ...EMPTY, ...cells, kind, label, sno });
const zero: Partial<TsCells> = { l: 0, kg: 0, kg_fat: 0, kg_snf: 0 };

/** Stock entries that take milk out, by the label STG gives them. */
const OUT = new Set([...Object.values(STOCK_ENTRY_TYPES).filter((t) => t.direction === 'out').map((t) => t.label.toUpperCase()), 'TO METRO / UNION', 'DESPATCH', 'LAB SAMPLE']);
const DESPATCH: Array<[string, string]> = [['AMBATTUR', 'AMBATTUR-RCM'], ['SNR', 'SNR-RCM'], ['DCPP', 'DCPP-SSM'], ['ERODE', 'ERODE -SSM'], ['COIMBATORE', 'CBE-SSM']];
const RETURNS: Array<[string, string]> = [
  ['LAB SAMPLE RETURN', 'LAB SAMPLE RTN'], ['WATER FLUSH', 'WF'], ['WATER', 'WATER'], ['SMP', 'SMP'], ['BUTTER', 'BUTTER'], ['RINSE MILK', 'RINSE MILK'],
  ['BUTTER MILK', 'BUTTER MILK'], ['DELITE SACHET RETURN', 'DLT SACHET RTN'], ['FCM SACHET RETURN', 'FCM SACHET RTN'], ['STD SACHET RETURN', 'STD SACHET RTN'],
];
const OTHER: Array<[string, string]> = [['TO KHOA', 'TO KHOA'], ['LAB SAMPLE', 'LAB SAMPLE'], ['CREAM CONVERSION', 'CREAM-CONVERSION']];

/** What went into cup curd; the rest of the STG curd block is pouch curd. */
export interface CurdPart { l: number; kg: number; kg_fat: number; kg_snf: number }
const NO_CURD: CurdPart = { l: 0, kg: 0, kg_fat: 0, kg_snf: 0 };

function curdPart({ l, kg, kg_fat, kg_snf }: CurdPart): Partial<TsCells> {
  if (!l && !kg) return zero;
  return { l, kg, fat: kg ? (kg_fat / kg) * 100 : 0, snf: kg ? (kg_snf / kg) * 100 : 0, sg: l ? kg / l : null, kg_fat, kg_snf };
}

/** Several STG lines as one: quantities added, fat and SNF % from the totals. */
function add(lines: Array<StgLine | undefined>): Partial<TsCells> {
  const found = lines.filter((x): x is StgLine => !!x && !!(x.l || x.kg));
  if (!found.length) return zero;
  if (found.length === 1) { const [x] = found; return Object.fromEntries(KEYS.map((k) => [k, x[k]])) as unknown as TsCells; }
  const sum = (k: 'l' | 'kg' | 'kg_fat' | 'kg_snf') => r3(found.reduce((a, x) => a + (x[k] ?? 0), 0));
  const kg = sum('kg'), l = sum('l'), kgFat = sum('kg_fat'), kgSnf = sum('kg_snf');
  return { l, kg, fat: kg ? (kgFat / kg) * 100 : 0, snf: kg ? (kgSnf / kg) * 100 : 0, sg: l ? kg / l : null, kg_fat: kgFat, kg_snf: kgSnf };
}

/** Sachet filling and local sale of a product, at the sheet's fixed fat and SNF. */
function sale(l: number, fat: number, snf: number): Partial<TsCells> {
  const sg = 1 + (snf - 0.2 * fat - 0.36) / 250;
  return { l, kg: l * sg, fat, snf, sg, kg_fat: (l * sg * fat) / 100, kg_snf: (l * sg * snf) / 100 };
}

const total = (label: string, rows: TsSide[], kind: TsKind = 'total'): TsSide => {
  const sum = (k: 'l' | 'kg' | 'kg_fat' | 'kg_snf') => rows.reduce((a, x) => a + (x[k] ?? 0), 0);
  return side(kind, label, { l: sum('l'), kg: sum('kg'), kg_fat: sum('kg_fat'), kg_snf: sum('kg_snf') });
};
const numbered = (rows: Array<[string, Partial<TsCells>]>) => rows.map(([label, cells], n) => side('line', label, cells, n + 1));

export function buildTs(sections: StgSection[], normPct: number, k: StgNorms = DEFAULT_NORMS, cup: CurdPart = NO_CURD): TsRow[] {
  const by = new Map(sections.map((s) => [s.key, s]));
  const find = (key: string, where: 'receipts' | 'disposals', label: string) => by.get(key)![where].find((x) => x.label === label);
  const stock = (where: 'receipts' | 'disposals', label: string): Array<[string, Partial<TsCells>]> => [
    ['WM', add([find('wm', where, label)])], ['SSM', add([find('skim', where, label)])], ['CREAM', add([find('cream', where, label)])],
    ['DLT MILK', add([find('delite', where, label)])], ['FC.MILK', add([find('fcm', where, label)])], ['STD.Milk', add([find('std', where, label)])],
    // powder is counted in kg: no litres
    ['SMP', { ...add([find('smp', where, label)]), l: null }], ['BUTTER', zero],
  ];

  // ---- arrivals
  const opening = numbered(stock('receipts', 'OB'));
  const inLines = [...by.get('wm')!.receipts, ...by.get('skim')!.receipts].filter((x) => !["BMC's", 'SKIMMILK RECEIPT', 'Total', 'OB', 'Grand Total'].includes(x.label));
  const named = (label: string) => inLines.filter((x) => x.label === label || (label === 'WATER' && x.label === 'WF/WATER'));
  const smpIn = by.get('smp')!.receipts.filter((x) => x.label === 'SMP FOR SNF BOOSTING');
  const known = new Set([...RETURNS.map(([k]) => k), 'WF/WATER']);
  const receipts = numbered([
    ["BMC's", add([find('wm', 'receipts', "BMC's")])],
    ...RETURNS.map(([key, label]): [string, Partial<TsCells>] => [label, key === 'SMP' ? { ...add(smpIn), l: null } : add(named(key))]),
    ...inLines.filter((x) => !known.has(x.label) && x.l).map((x): [string, Partial<TsCells>] => [x.label, add([x])]),
  ]);

  // ---- disposals
  const out = ['wm', 'skim', 'cream', 'delite', 'fcm', 'std'].flatMap((key) => by.get(key)!.disposals.filter((x) => OUT.has(x.label)).map((x) => ({ key, x })));
  const isSale = (o: { key: string; x: StgLine }) => ['delite', 'fcm', 'std'].includes(o.key) && ['DESPATCH', 'LOCAL SALE'].includes(o.x.label);
  const rest = out.filter((o) => !isSale(o));
  const labelled = (label: string) => add(rest.filter((o) => o.x.label === label).map((o) => o.x));
  const listed = new Set([...DESPATCH.map(([k]) => k), ...OTHER.map(([k]) => k)]);
  // the TS sheet has no curd stock: its curd lines are what was made
  const made = find('curd', 'receipts', 'Total');
  const pouch: CurdPart = { l: (made?.l ?? 0) - cup.l, kg: (made?.kg ?? 0) - cup.kg, kg_fat: (made?.kg_fat ?? 0) - cup.kg_fat, kg_snf: (made?.kg_snf ?? 0) - cup.kg_snf };
  const extra = [...new Set(rest.filter((o) => !listed.has(o.x.label) && o.x.l).map((o) => o.x.label))];
  const isDespatch = (label: string) => label !== 'LOCAL SALE';
  const despatch: TsSide[] = numbered([
    ...DESPATCH.map(([key, label]): [string, Partial<TsCells>] => [label, labelled(key)]),
    ...extra.filter(isDespatch).map((label): [string, Partial<TsCells>] => [label, labelled(label)]),
  ]);
  const sold = (key: string, fat: number, snf: number) => sale(
    (find(key, 'disposals', 'SACHET FILLING/SALE')?.l ?? 0) + out.filter((o) => o.key === key && isSale(o)).reduce((a, o) => a + (o.x.l ?? 0), 0), fat, snf);
  const local = numbered([['DLT MILK', sold('delite', k.stg_delite_fat, k.stg_delite_snf)], ['FC.MILK', sold('fcm', k.stg_fcm_fat, k.stg_fcm_snf)], ['STD.Milk', sold('std', k.stg_std_fat, k.stg_std_snf)]]);
  const other = numbered([
    ['DT.MILK(POUCH CURD)', curdPart(pouch)], ['DT.MILK (CUP CURD)', curdPart(cup)],
    ...OTHER.map(([key, label]): [string, Partial<TsCells>] => [label, labelled(key)]),
    ...extra.filter((l) => !isDespatch(l)).map((label): [string, Partial<TsCells>] => [label, labelled(label)]),
  ]);
  const closing = numbered(stock('disposals', 'CB'));

  // ---- the two sides
  const despatchTotal = total('TOTAL', despatch), localTotal = total('TOTAL', local), otherTotal = total('TOTAL', other), closingTotal = total('TOTAL', closing);
  const right = [
    side('head', 'DESPATCH/SALE'), ...despatch, despatchTotal,
    side('head', 'LOCAL SALES'), ...local, localTotal,
    side('head', 'OTHER DISPOSAL'), ...other, otherTotal,
    side('head', 'C/B'), ...closing,
  ];
  const openingTotal = total('TOTAL', opening), receiptTotal = total('TOTAL', receipts);
  const left = [side('head', 'O/B'), ...opening, openingTotal, side('head', 'RECEIPTS'), ...receipts];
  // the last total of both sides sits on the same row
  const height = Math.max(left.length, right.length);
  while (left.length < height) left.push(side('blank'));
  while (right.length < height) right.push(side('blank'));
  left.push(receiptTotal); right.push(closingTotal);
  left.push(side('blank')); right.push(side('blank'));
  const arrived = total('G.TOTAL', [openingTotal, receiptTotal], 'grand');
  const disposed = total('G.TOTAL', [despatchTotal, localTotal, otherTotal, closingTotal], 'grand');
  left.push(arrived); right.push(disposed);
  const lossFat = disposed.kg_fat! - arrived.kg_fat!, lossSnf = disposed.kg_snf! - arrived.kg_snf!;
  const foot: TsSide[] = [
    side('loss', 'LOSS/GAIN', { kg_fat: lossFat, kg_snf: lossSnf }),
    side('pct', 'LOSS/GAIN%', { kg_fat: arrived.kg_fat ? (lossFat / arrived.kg_fat) * 100 : 0, kg_snf: arrived.kg_snf ? (lossSnf / arrived.kg_snf) * 100 : 0 }),
    side('norm', 'CMPDD LOSS %', { kg_fat: normPct, kg_snf: normPct }),
  ];
  for (const f of foot) { left.push(side('blank')); right.push(f); }
  return left.map((l, n) => ({ left: l, right: right[n] }));
}

export const TS_TITLE = 'DAILY-MILK SOLID BALANCE';
const FORMATS = ['0', '0', '0.00', '0.00', '0.000', '0.000', '0.000'];

export async function buildTsWorkbook(rows: TsRow[], date: string, unionName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('TS', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 } });
  const thin = { style: 'thin' as const };
  const box = (cell: ExcelJS.Cell, bold = false, size = 11) => {
    cell.border = { top: thin, bottom: thin, left: thin, right: thin };
    cell.font = { name: 'Cambria', size, bold };
  };
  const arrived = rows.find((r) => r.left.kind === 'grand')?.left;
  const normPct = rows.find((r) => r.right.kind === 'norm')?.right.kg_fat ?? 0;
  ws.mergeCells('A1:R1');
  ws.getCell('A1').value = unionName;
  ws.mergeCells('A2:P2');
  ws.getCell('A2').value = TS_TITLE;
  ws.mergeCells('Q2:R2');
  ws.getCell('Q2').value = ddmmyyyy(date);
  for (const a of ['A1', 'A2', 'Q2']) { box(ws.getCell(a), true, 13); ws.getCell(a).alignment = { horizontal: 'center' }; }
  const heads = ['Milk (Lit)', 'Milk (Kg)', 'Avg Fat %', 'Avg SNF %', 'Sp. Gr', 'Kg Fat', 'Kg SNF'];
  ['S.no', 'Arrival', ...heads, 'S.no', 'Disposal', ...heads].forEach((v, n) => { const c = ws.getCell(3, n + 1); c.value = v; box(c, true, 10); c.alignment = { horizontal: 'center', wrapText: true }; });
  rows.forEach((row, n) => {
    const r = n + 4;
    ([row.left, row.right] as const).forEach((x, half) => {
      const first = half * 9 + 1;
      const bold = x.kind !== 'line';
      [x.sno, x.label || null, ...KEYS.map((k) => x[k])].forEach((v, c) => {
        const cell = ws.getCell(r, first + c);
        cell.value = v;
        box(cell, bold);
        if (c >= 2) cell.numFmt = FORMATS[c - 2];
        const key = KEYS[c - 2];
        if ((x.kind === 'loss' || x.kind === 'pct') && (key === 'kg_fat' || key === 'kg_snf')
          && beyondNorm(v, x.kind === 'pct' ? 100 : arrived?.[key], normPct)) redFont(cell);
      });
    });
  });
  [6, 24, 11, 11, 8, 8, 8, 11, 11, 6, 26, 11, 11, 8, 8, 8, 11, 11].forEach((w, c) => { ws.getColumn(c + 1).width = w; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
