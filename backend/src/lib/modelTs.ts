/**
 * The plant's MODEL TS sheet (total solids details), in the sheet's row order, worked from the day's STG blocks.
 * The sheet's own slips are not copied: the curd line takes the curd that went out (not the receipt total), nothing
 * is read from another day's file, CBE is listed once (the repeated row is DCPP, as on STG), and butter, butter oil,
 * WMP and powder used for other work are counted so they do not show as loss. Pure functions.
 */
import { OUT_LABELS, add, numbered, side, total, type TsCells, type TsRow, type TsSide } from './tsReport';
import type { StgLine, StgSection } from './stg';

export const MODEL_TS_TITLE = 'TOTAL SOLIDS DETAILS';
/** Whole milk received by tanker (a manual receipt), which STG adds to the BMC line. */
export interface TankerReceipt { l: number; kg: number; kg_fat: number; kg_snf: number }

type Cells = Array<[string, Partial<TsCells>]>;
const DESPATCH: Array<[string, string]> = [['AMBATTUR', 'AMBATTUR-SSM'], ['SNR', 'SNR-SSM'], ['COIMBATORE', 'CBE-SSM'], ['ERODE', 'ERODE -SSM'], ['DCPP', 'DCPP-SSM']];
const RETURNS: Array<[string, string]> = [
  ['LAB SAMPLE RETURN', 'LAB SAMPLE RTN'], ['WATER FLUSH', 'WF'], ['SMP', 'SMP'], ['RINSE MILK', 'RINSE MILK'], ['BUTTER MILK', 'BUTTER MILK'],
  ['DELITE SACHET RETURN', 'DLT SACHET RTN'], ['FCM SACHET RETURN', 'FCM SACHET RTN'], ['STD SACHET RETURN', 'STD SACHET RTN'],
  ['BUTTER', 'BUTTER'], ['BUTTER OIL', 'BUTTER OIL'], ['WMP', 'WMP'], ['WATER', 'WATER'],
];
const OTHER: Array<[string, string]> = [['TO KHOA', 'TO KHOA'], ['LAB SAMPLE', 'LAB SAMPLE'], ['CREAM CONVERSION', 'CREAM-CON']];
const PRODUCTS = ['delite', 'fcm', 'std'];

/** Powder and solids are counted in kg: no litres. */
const dry = (cells: Partial<TsCells>): Partial<TsCells> => ({ ...cells, l: null });
const used = (cells: Partial<TsCells>) => !!(cells.l || cells.kg);

export function buildModelTs(sections: StgSection[], normPct: number, tanker: TankerReceipt = { l: 0, kg: 0, kg_fat: 0, kg_snf: 0 }): TsRow[] {
  const by = new Map(sections.map((s) => [s.key, s]));
  const lines = (key: string, where: 'receipts' | 'disposals') => by.get(key)?.[where] ?? [];
  const find = (key: string, where: 'receipts' | 'disposals', label: string) => lines(key, where).find((x) => x.label === label);

  // ---- stock at both ends: the sheet's eight lines, and curd / WMP / butter oil only when there is some
  const stock = (where: 'receipts' | 'disposals', label: 'OB' | 'CB'): Cells => {
    const at = (key: string) => add([find(key, where, label)]);
    const also: Cells = ([['CURD', at('curd')], ['SET CURD', at('setcurd')], ['WMP', dry(at('wmp'))], ['BUTTER OIL', dry(at('oil'))]] as Cells).filter(([, c]) => used(c));
    return [
      ['WM', at('wm')], ['SSM', at('skim')], ['CREAM', at('cream')], ['DLT MILK', at('delite')], ['FC.MILK', at('fcm')], ['STD.Milk', at('std')],
      ['SMP', dry(at('smp'))], ['BUTTER', dry(at('butter'))], ...also,
    ];
  };

  // ---- receipts
  const inLines = [...lines('wm', 'receipts'), ...lines('skim', 'receipts')].filter((x) => !["BMC's", 'SKIMMILK RECEIPT', 'Total', 'OB', 'Grand Total'].includes(x.label));
  const bmc = find('wm', 'receipts', "BMC's");
  const lot = (l: number, kg: number, kgFat: number, kgSnf: number): StgLine => ({
    label: '', l, kg, kg_fat: kgFat, kg_snf: kgSnf, fat: kg ? (kgFat / kg) * 100 : 0, snf: kg ? (kgSnf / kg) * 100 : 0, sg: l ? kg / l : null,
  });
  const bmcOnly = bmc && tanker.l ? lot((bmc.l ?? 0) - tanker.l, (bmc.kg ?? 0) - tanker.kg, (bmc.kg_fat ?? 0) - tanker.kg_fat, (bmc.kg_snf ?? 0) - tanker.kg_snf) : bmc;
  const powder = (key: string, label: string) => dry(add(lines(key, 'receipts').filter((x) => x.label === label)));
  const solids: Record<string, Partial<TsCells>> = { SMP: powder('smp', 'SMP FOR SNF BOOSTING'), BUTTER: powder('butter', 'BUTTER'), 'BUTTER OIL': powder('oil', 'BUTTER OIL'), WMP: powder('wmp', 'WMP') };
  const returned = (key: string) => add(inLines.filter((x) => x.label === key || (key === 'WATER' && x.label === 'WF/WATER')));
  const known = new Set([...RETURNS.map(([k]) => k), 'WF/WATER']);
  const receipts = numbered([
    ['P.VELUR CC (TANKER)', add([tanker.l ? lot(tanker.l, tanker.kg, tanker.kg_fat, tanker.kg_snf) : undefined])],
    ["BMC's", add([bmcOnly])],
    ...RETURNS.map(([key, label]): [string, Partial<TsCells>] => [label, solids[key] ?? returned(key)]),
    ...inLines.filter((x) => !known.has(x.label) && x.l).map((x): [string, Partial<TsCells>] => [x.label, add([x])]),
  ]);

  // ---- what went out
  const out = ['wm', 'skim', 'cream', ...PRODUCTS].flatMap((key) => lines(key, 'disposals')
    .filter((x) => OUT_LABELS.has(x.label) || (key === 'cream' && x.label === 'CHURNING')).map((x) => ({ key, x })));
  const isSale = (o: { key: string; x: StgLine }) => PRODUCTS.includes(o.key) && ['DESPATCH', 'LOCAL SALE'].includes(o.x.label);
  const rest = out.filter((o) => !isSale(o));
  const labelled = (label: string) => add(rest.filter((o) => o.x.label === label).map((o) => o.x));
  const listed = new Set([...DESPATCH.map(([k]) => k), ...OTHER.map(([k]) => k), 'LOCAL SALE']);
  const extra = [...new Set(rest.filter((o) => !listed.has(o.x.label) && o.x.l).map((o) => o.x.label))];
  const isDespatch = (label: string) => /DESPATCH|METRO|UNION/.test(label);

  const despatch = numbered([
    ...DESPATCH.map(([key, label]): [string, Partial<TsCells>] => [label, labelled(key)]),
    ...extra.filter(isDespatch).map((label): [string, Partial<TsCells>] => [label, labelled(label)]),
  ]);
  const sold = (key: string) => add([find(key, 'disposals', 'SACHET FILLING/SALE'), ...out.filter((o) => o.key === key && isSale(o)).map((o) => o.x)]);
  const local = numbered([['DLT MILK', sold('delite')], ['FC.MILK', sold('fcm')], ['STD.Milk', sold('std')], ['OTHERS', labelled('LOCAL SALE')]]);

  // powder and solids that left without going into a milk batch (stock entries, other process use)
  const process = dry(add(lines('smp', 'disposals').filter((x) => x.label === 'PROCESS USE')));
  const solidOut: Cells = ['wmp', 'butter', 'oil'].flatMap((key) => lines(key, 'disposals')
    .filter((x) => x.kg && !['DLT MILK', 'FC.MILK', 'STD.Milk', 'Total', 'CB', 'Grand Total', 'Loss/Gain', 'Loss/Gain %', 'CMPDD Norms %'].includes(x.label))
    .map((x): [string, Partial<TsCells>] => [`${by.get(key)!.title.replace(' FOR RSM', '')} - ${x.label}`, dry(add([x]))]));
  const other = numbered([
    ['SMP', process],
    ['CURD/ BM', add([find('curd', 'disposals', 'SACHET FILLING/SALE'), find('setcurd', 'disposals', 'SACHET FILLING/SALE')])],
    ...OTHER.map(([key, label]): [string, Partial<TsCells>] => [label, labelled(key)]),
    ...extra.filter((l) => !isDespatch(l)).map((label): [string, Partial<TsCells>] => [label, labelled(label)]),
    ...solidOut,
  ]);

  // ---- the two sides
  const opening = numbered(stock('receipts', 'OB')), closing = numbered(stock('disposals', 'CB'));
  const openingTotal = total('TOTAL', opening), receiptTotal = total('TOTAL', receipts);
  const despatchTotal = total('TOTAL', despatch), localTotal = total('TOTAL', local), otherTotal = total('TOTAL', other), closingTotal = total('TOTAL', closing);
  const left: TsSide[] = [side('head', 'O/B'), ...opening, openingTotal, side('head', 'RECEIPTS'), ...receipts];
  const right: TsSide[] = [
    side('head', 'DESPATCH/SALE'), ...despatch, despatchTotal,
    side('head', 'LOCAL SALES'), ...local, localTotal,
    side('head', 'OTHER DISPOSAL'), ...other, otherTotal,
    side('head', 'C/B'), ...closing,
  ];
  const height = Math.max(left.length, right.length);
  while (left.length < height) left.push(side('blank'));
  while (right.length < height) right.push(side('blank'));
  left.push(receiptTotal); right.push(closingTotal);
  const arrived = total('G.TOTAL', [openingTotal, receiptTotal], 'grand');
  const disposed = total('G.TOTAL', [despatchTotal, localTotal, otherTotal, closingTotal], 'grand');
  left.push(arrived); right.push(disposed);
  const lossFat = disposed.kg_fat! - arrived.kg_fat!, lossSnf = disposed.kg_snf! - arrived.kg_snf!;
  for (const f of [
    side('loss', 'LOSS', { kg_fat: lossFat, kg_snf: lossSnf }),
    side('pct', 'LOSS%', { kg_fat: arrived.kg_fat ? (lossFat / arrived.kg_fat) * 100 : 0, kg_snf: arrived.kg_snf ? (lossSnf / arrived.kg_snf) * 100 : 0 }),
    side('norm', 'CMPDD LOSS %', { kg_fat: normPct, kg_snf: normPct }),
  ]) { left.push(side('blank')); right.push(f); }
  return left.map((l, n) => ({ left: l, right: right[n] }));
}
