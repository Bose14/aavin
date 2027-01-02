/**
 * The plant's STG sheet (statement of each product: receipt and disposal), in the format of 01-05-2026 and worked
 * with the sheet's formulas, including its hand-written parts: the +8.5 / +3 kg separation adjustment, the +1 kg on
 * the Delite total, the 1.0275 used for the BMC fat and SNF % and the fixed fat / SNF of the closing balances.
 * Where the sheet links a wrong cell (Delite and STD reading each other's SNF, a CBE skim row left out of the
 * total, a different SMP fat on the STD row) the right figure is used. The sheet's fixed 0.05 / 8 for the skim closing
 * balance is not used either: it shows a loss that did not happen, so the day's average stays. Pure functions; figures come from `stgStore.ts`.
 */
import { beyondNorm, redFont } from './excelRed';
import ExcelJS from 'exceljs';
import { ddmmyyyy } from './common';
import { DEFAULT_NORMS, type StgNorms } from './normDefs';


export interface Quality { l: number; fat: number; snf: number }
export interface Named extends Quality { label: string }
export interface Sale { label: string; l: number }
/** A solid ingredient or stock: weighed in kg, with its own fat and SNF in kg. */
export interface Solid { kg: number; kg_fat: number; kg_snf: number }
export const SOLIDS = [
  { code: 'WMP', key: 'wmp', label: 'WMP', title: 'WMP FOR RSM' },
  { code: 'BUTTER', key: 'butter', label: 'BUTTER', title: 'BUTTER FOR RSM' },
  { code: 'BUTTER_OIL', key: 'oil', label: 'BUTTER OIL', title: 'BUTTER OIL FOR RSM' },
] as const;
export type SolidCode = (typeof SOLIDS)[number]['code'];
export interface SolidStock { ob: Solid; received: Solid; used: Array<Solid & { label: string }> }

export interface MilkIn {
  ob_l: number; wm_l: number; wm_snf: number; skim_l: number; smp_kg: number; cream_l: number; water_l: number;
  filled_l: number; others: Sale[];
  /** WMP, butter and butter oil that went into the batches. */
  solids?: Partial<Record<SolidCode, Solid>>;
}
export interface StgInput {
  wm: { ob: Quality; bmc: { l: number; kg: number; kg_fat: number; kg_snf: number }; receipts: Named[]; disposals: Sale[] };
  skim: { ob: Quality; receipts: Named[]; despatch: Sale[] };
  cream: { ob: { l: number; fat: number }; disposals: Sale[] };
  /** The separation of the day: whole milk used, and the cream and skim milk that came out. */
  sep: { milk_l: number; cream_l: number; cream_fat: number; skim_l: number; skim_fat: number; skim_snf: number };
  delite: MilkIn; fcm: MilkIn; std: MilkIn;
  curd: { ob_l: number; milk_l: number; /** whole milk (not Delite) inside milk_l */ wm_l?: number; milk_fat: number; milk_snf: number; skim_l: number; smp_kg: number; cup_smp_kg?: number; water_l: number;
    /** Curd milk packed into sachets (litres), other disposals of curd, and curd that came in other than by making it. */
    filled_l?: number; others?: Sale[]; receipts?: Named[] };
  /** Cream churned into butter. */
  churn_l?: number;
  solids?: Partial<Record<SolidCode, SolidStock>>;
  /** Delite milk that went into pouch curd and cup curd (a disposal of Delite). */
  delite_curd: Sale[];
  smp: { ob_kg: number; received_kg: number; process_kg?: number };
}

export interface StgLine { label: string; l: number | null; kg: number | null; fat: number | null; snf: number | null; sg: number | null; kg_fat: number | null; kg_snf: number | null }
export interface StgSection { key: string; title: string; receipts: StgLine[]; disposals: StgLine[] }

const round = (x: number, n: number) => { const f = 10 ** n; return Math.round((x + Math.sign(x) * 1e-9) * f) / f; };
const sgRaw = (fat: number, snf: number) => 1 + (snf - (fat * 0.2 + 0.36)) / 250;
const sg = (fat: number, snf: number) => round(sgRaw(fat, snf), 4);
const creamSnf = (fat: number) => (100 - fat) / 11;
const sum = (rows: StgLine[], k: 'l' | 'kg' | 'kg_fat' | 'kg_snf') => rows.reduce((a, x) => a + (x[k] ?? 0), 0);

const blank = (label: string): StgLine => ({ label, l: null, kg: null, fat: null, snf: null, sg: null, kg_fat: null, kg_snf: null });
/** Litres with fat and SNF: SP.G rounded to 4, kg = L x SG, kg fat = ROUND(SG x fat x L / 100, 3). */
function milk(label: string, l: number, fat: number, snf: number): StgLine {
  if (!l) return { ...blank(label), l: 0, kg: 0, fat, snf, kg_fat: 0, kg_snf: 0 };
  const g = sg(fat, snf);
  return { label, l, kg: l * g, fat, snf, sg: g, kg_fat: round((g * fat * l) / 100, 3), kg_snf: round((g * snf * l) / 100, 3) };
}
/** Powder: weighed in kg; kg fat = kg x fat %. */
const powderOf = (label: string, kg: number, k: StgNorms): StgLine => ({ ...blank(label), kg, fat: k.stg_smp_fat, snf: k.stg_smp_snf, sg: sg(k.stg_smp_fat, k.stg_smp_snf), kg_fat: (kg * k.stg_smp_fat) / 100, kg_snf: (kg * k.stg_smp_snf) / 100 });
const water = (label: string, l: number): StgLine => ({ ...blank(label), l, kg: l, fat: 0, snf: 0, sg: 1, kg_fat: 0, kg_snf: 0 });
const totals = (label: string, l: number | null, kg: number, kgFat: number, kgSnf: number): StgLine => ({ ...blank(label), l, kg, kg_fat: kgFat, kg_snf: kgSnf });

const NO_SOLID: Solid = { kg: 0, kg_fat: 0, kg_snf: 0 };
const solid = (label: string, x: Solid = NO_SOLID): StgLine => ({
  ...blank(label), kg: x.kg, fat: x.kg ? (x.kg_fat / x.kg) * 100 : null, snf: x.kg ? (x.kg_snf / x.kg) * 100 : null, kg_fat: x.kg_fat, kg_snf: x.kg_snf,
});

/** Weighted fat and SNF of several lots, with the unrounded SG, as the sheet's side calculation does. */
function average(lots: Quality[]): { fat: number; snf: number } {
  let u = 0, z = 0, a = 0;
  for (const x of lots) { const kg = x.l * sgRaw(x.fat, x.snf); u += kg; z += (kg * x.fat) / 100; a += (kg * x.snf) / 100; }
  return u ? { fat: (z / u) * 100, snf: (a / u) * 100 } : { fat: 0, snf: 0 };
}

/** Adds the total, opening/closing balance, grand total and loss/gain rows the way every block of the sheet does. */
function section(key: string, title: string, receipts: StgLine[], ob: StgLine, disposals: StgLine[], opts: {
  cb: (litres: number) => StgLine; adjust?: number; stdSg?: number; /** decimals of the litres worked back from the kg */ dp?: number; norm?: number;
}): StgSection {
  const rKg = sum(receipts, 'kg') + (opts.adjust ?? 0);
  // product blocks work the total litres back from the total kg
  const rL = opts.stdSg ? round(rKg / opts.stdSg, opts.dp ?? 0) : sum(receipts, 'l');
  const total = totals('Total', rL, rKg, sum(receipts, 'kg_fat'), sum(receipts, 'kg_snf'));
  const grand = totals('Grand Total', rL + (ob.l ?? 0), rKg + (ob.kg ?? 0), total.kg_fat! + (ob.kg_fat ?? 0), total.kg_snf! + (ob.kg_snf ?? 0));
  const used = totals('Total', sum(disposals, 'l'), sum(disposals, 'kg'), sum(disposals, 'kg_fat'), sum(disposals, 'kg_snf'));
  const cb = opts.cb(grand.l! - used.l!);
  const out = totals('Grand Total', used.l! + cb.l!, used.kg! + cb.kg!, used.kg_fat! + cb.kg_fat!, used.kg_snf! + cb.kg_snf!);
  const loss = totals('Loss/Gain', out.l! - grand.l!, out.kg! - grand.kg!, out.kg_fat! - grand.kg_fat!, out.kg_snf! - grand.kg_snf!);
  const pct = { ...blank('Loss/Gain %'), kg_fat: grand.kg_fat ? (loss.kg_fat! / grand.kg_fat) * 100 : 0, kg_snf: grand.kg_snf ? (loss.kg_snf! / grand.kg_snf) * 100 : 0 };
  const norm = opts.norm ?? 0.5;
  return {
    key, title,
    receipts: [...receipts, total, { ...ob, label: 'OB' }, grand],
    disposals: [...disposals, used, { ...cb, label: 'CB' }, out, loss, pct, { ...blank('CMPDD Norms %'), kg_fat: norm, kg_snf: norm }],
  };
}

export function buildStg(i: StgInput, normPct = 0.5, k: StgNorms = DEFAULT_NORMS): StgSection[] {
  const powder = (label: string, kg: number) => powderOf(label, kg, k);
  const bmc = i.wm.bmc;
  const bmcFat = bmc.l ? (bmc.kg_fat / bmc.l / k.stg_bmc_density) * 100 : 0;
  const bmcSnf = bmc.l ? (bmc.kg_snf / bmc.l / k.stg_bmc_density) * 100 : 0;
  // whole milk average of the day (receipts from the BMCs and the opening balance)
  const wmAvg = average([{ l: bmc.l, fat: bmcFat, snf: bmcSnf }, i.wm.ob]);

  // cream: what came out of separation, averaged with the opening balance
  const creamIn = i.sep.cream_l;
  const creamKg = creamIn * sgRaw(i.sep.cream_fat, creamSnf(i.sep.cream_fat));
  const creamRec: StgLine = creamIn
    ? { ...milk('CREAM', creamIn, i.sep.cream_fat, creamSnf(i.sep.cream_fat)), kg: creamKg }
    : milk('CREAM', 0, 0, 0);
  const creamAvg = average([{ l: creamIn, fat: i.sep.cream_fat, snf: creamSnf(i.sep.cream_fat) }, { l: i.cream.ob.l, fat: i.cream.ob.fat, snf: creamSnf(i.cream.ob.fat) }]);
  const creamAt = (label: string, l: number) => milk(label, l, creamAvg.fat, creamSnf(creamAvg.fat));

  // skim milk: from separation, averaged with the opening balance
  const skimRec = milk('SKIMMILK RECEIPT', i.sep.skim_l, i.sep.skim_fat, i.sep.skim_snf);
  const skimAvg = average([{ l: i.sep.skim_l, fat: i.sep.skim_fat, snf: i.sep.skim_snf }, ...i.skim.receipts, i.skim.ob]);
  const skimAsReceived = (label: string, l: number) => milk(label, l, i.sep.skim_l ? i.sep.skim_fat : skimAvg.fat, i.sep.skim_l ? i.sep.skim_snf : skimAvg.snf);

  // ---- product blocks
  const productReceipts = (m: MilkIn, wmSnf: number) => [
    milk('WHOLE MILK', m.wm_l, wmAvg.fat, wmSnf),
    milk('SKIMMED MILK', m.skim_l, skimAvg.fat, skimAvg.snf),
    powder('SMP', m.smp_kg),
    creamAt('CREAM', m.cream_l),
    ...SOLIDS.map((x) => solid(x.label, m.solids?.[x.code])),
    water('WATER', m.water_l),
  ];
  const curdRec = [
    milk('WHOLE MILK', i.curd.milk_l, i.curd.milk_fat, i.curd.milk_snf),
    skimAsReceived('SKIMMED MILK', i.curd.skim_l),
    powder('SMP', i.curd.smp_kg),
    water('WATER', i.curd.water_l),
    ...(i.curd.receipts ?? []).map((x) => milk(x.label, x.l, x.fat, x.snf)),
  ];
  // as in the other product blocks, total litres are worked back from the kg with the curd's own SG (1.5 / 11.5 gives 1.0434)
  const curdSg = sg(k.stg_curd_fat, k.stg_curd_snf);
  const curdAt = (label: string, l: number) => milk(label, l, k.stg_curd_fat, k.stg_curd_snf);
  // what left the curd stock is what was packed or sold, not what was made: the rest is the closing balance
  const curd = section('curd', 'CURD', curdRec, curdAt('OB', i.curd.ob_l), [
    curdAt('SACHET FILLING/SALE', i.curd.filled_l ?? 0), ...(i.curd.others ?? []).filter((o) => o.l).map((o) => curdAt(o.label, o.l)),
  ], { cb: (l) => curdAt('CB', l), stdSg: curdSg, dp: 2, norm: normPct });

  // set curd: the sheet keeps the block; the app has no set curd product yet, so it is nil
  const setCurd = section('setcurd', 'SET CURD', [
    milk('WHOLE MILK/DELITE MILK', 0, k.stg_delite_fat, k.stg_delite_snf), milk('SKIMMED MILK', 0, 0.03, 8.4), powder('SMP', 0), water('WF', 0), water('WATER', 0),
  ], milk('OB', 0, k.stg_curd_fat, k.stg_curd_snf), [milk('SACHET FILLING/SALE', 0, k.stg_curd_fat, k.stg_curd_snf)], { cb: (l) => milk('CB', l, k.stg_curd_fat, k.stg_curd_snf), norm: normPct });

  const product = (key: string, title: string, m: MilkIn, wmSnf: number, fat: number, snf: number, adjust: number, stdSg: number, extra: StgLine[]) => {
    const rec = productReceipts(m, wmSnf);
    return section(key, title, rec, milk('OB', m.ob_l, fat, snf), [
      milk('SACHET FILLING/SALE', m.filled_l, fat, snf), ...extra, ...m.others.filter((o) => o.l).map((o) => milk(o.label, o.l, fat, snf)),
    ], { cb: (l) => milk('CB', l, fat, snf), adjust: sum(rec, 'kg') ? adjust : 0, stdSg, norm: normPct });
  };
  // the curd rows carry the curd block's own whole milk figures
  const curdMilk = curdRec[0];
  const deliteCurd = i.delite_curd.map((c) => milk(c.label, c.l, i.curd.milk_fat, i.curd.milk_snf));
  if (deliteCurd[0] && curdMilk.l === deliteCurd[0].l) deliteCurd[0] = { ...curdMilk, label: deliteCurd[0].label };
  // the standard specific gravity of each product follows from its standard fat and SNF (unrounded: 1.02976 for FCM 6 / 9, 1.02896 for STD 4.5 / 8.5; Delite's is rounded to 4 places as on the sheet)
  const delite = product('delite', 'DELITE', i.delite, i.delite.wm_snf, k.stg_delite_fat, k.stg_delite_snf, k.stg_delite_adjust_kg, sg(k.stg_delite_fat, k.stg_delite_snf), deliteCurd);
  const fcm = product('fcm', 'FCM', i.fcm, i.fcm.wm_snf, k.stg_fcm_fat, k.stg_fcm_snf, 0, sgRaw(k.stg_fcm_fat, k.stg_fcm_snf), []);
  const std = product('std', 'STD', i.std, i.std.wm_snf, k.stg_std_fat, k.stg_std_snf, 0, sgRaw(k.stg_std_fat, k.stg_std_snf), []);

  // ---- whole milk
  const wmRec: StgLine[] = [
    { label: "BMC's", l: bmc.l, kg: bmc.kg, fat: bmcFat, snf: bmcSnf, sg: bmc.l ? sg(bmcFat, bmcSnf) : null, kg_fat: bmc.kg_fat, kg_snf: bmc.kg_snf },
    ...i.wm.receipts.map((x) => milk(x.label, x.l, x.fat, x.snf)),
  ];
  const waterUsed = i.delite.water_l + i.fcm.water_l + i.std.water_l + i.curd.water_l;
  if (waterUsed) wmRec.push(water('WF/WATER', waterUsed));
  const wmAt = (label: string, l: number, snf = wmAvg.snf) => milk(label, l, wmAvg.fat, snf);
  const wmOut: StgLine[] = [
    wmAt('SEPERATION', i.sep.milk_l),
    wmAt('DLT MILK', i.delite.wm_l, i.delite.wm_snf),
    wmAt('FC.MILK', i.fcm.wm_l, i.fcm.wm_snf),
    wmAt('STD.Milk', i.std.wm_l, i.std.wm_snf),
    ...(i.curd.wm_l ? [wmAt('TM CURD', i.curd.wm_l)] : []),
    ...i.wm.disposals.map((d) => wmAt(d.label, d.l)),
  ];
  if (waterUsed) wmOut.push(water('WF/WATER', waterUsed));
  const wm = section('wm', 'TENTATIVE WHOLE MILK', wmRec, milk('OB', i.wm.ob.l, i.wm.ob.fat, i.wm.ob.snf), wmOut,
    { cb: (l) => milk('CB', l, wmAvg.fat, wmAvg.snf), norm: normPct });

  // ---- skim milk
  const skim = section('skim', 'SKIMMED MILK', [skimRec, ...i.skim.receipts.map((x) => milk(x.label, x.l, x.fat, x.snf))],
    milk('OB', i.skim.ob.l, i.skim.ob.fat, i.skim.ob.snf), [
      skimAsReceived('TM DELITE 3.5/8.5', i.delite.skim_l),
      skimAsReceived('TM MILK(CURD)', i.curd.skim_l),
      ...i.skim.despatch.map((d) => skimAsReceived(d.label, d.l)),
      ...(i.fcm.skim_l + i.std.skim_l ? [skimAsReceived('FCM / STD', i.fcm.skim_l + i.std.skim_l)] : []),
    ], { cb: (l) => milk('CB', l, skimAvg.fat, skimAvg.snf), norm: normPct });

  // ---- cream
  const cream = section('cream', 'CREAM', [creamRec],
    milk('OB', i.cream.ob.l, i.cream.ob.fat, creamSnf(i.cream.ob.fat)), [
      creamAt('FCM', i.fcm.cream_l), creamAt('STD', i.std.cream_l),
      ...(i.delite.cream_l ? [creamAt('DELITE', i.delite.cream_l)] : []),
      creamAt('CHURNING', i.churn_l ?? 0),
      ...i.cream.disposals.map((d) => creamAt(d.label, d.l)),
    ], { cb: (l) => creamAt('CB', l), norm: normPct });

  // ---- separation (no opening or closing balance: what goes in comes out)
  const sepIn = wmAt('WHOLE MILK', i.sep.milk_l);
  if (i.sep.milk_l) { sepIn.kg_fat = sepIn.kg_fat! + k.stg_sep_adj_fat_kg; sepIn.kg_snf = sepIn.kg_snf! + k.stg_sep_adj_snf_kg; }
  const sep = section('sep', 'SEPARATION', [sepIn], blank('OB'), [
    { ...skimRec, label: 'SKIMMILK' }, { ...creamRec, label: 'CREAM' },
  ], { cb: () => milk('CB', 0, 3.85, 7.97), norm: normPct });
  if (i.sep.milk_l) sep.receipts[0].label = `WHOLE MILK (incl. adjustment +${k.stg_sep_adj_fat_kg} fat, +${k.stg_sep_adj_snf_kg} SNF kg)`;

  // ---- SMP (kg only)
  const smpIn = [powder('SMP FOR SNF BOOSTING', i.smp.received_kg)];
  const smpOut = [
    powder('DLT MILK', i.delite.smp_kg), powder('FC.MILK', i.fcm.smp_kg), powder('STD.Milk', i.std.smp_kg),
    powder('TM MILK(CURD)', i.curd.smp_kg), powder('CUP CURD', i.curd.cup_smp_kg ?? 0),
    ...(i.smp.process_kg ? [powder('PROCESS USE', i.smp.process_kg)] : []),
  ];
  const smp = section('smp', 'SMP FOR RSM', smpIn.map((x) => ({ ...x, l: 0 })), { ...powder('OB', i.smp.ob_kg), l: 0 }, smpOut.map((x) => ({ ...x, l: 0 })), {
    cb: () => ({ ...powder('CB', i.smp.ob_kg + i.smp.received_kg - sum(smpOut, 'kg')), l: 0 }), norm: normPct,
  });

  // ---- WMP, butter and butter oil (kg only): what was in stock and came in, against what was used
  const solidBlocks = SOLIDS.map(({ code, key, label, title }) => {
    const x = i.solids?.[code] ?? { ob: NO_SOLID, received: NO_SOLID, used: [] };
    const used = x.used.map((u) => ({ ...solid(u.label, u), l: 0 }));
    const left = (k: keyof Solid) => x.ob[k] + x.received[k] - x.used.reduce((t, u) => t + u[k], 0);
    return section(key, title, [{ ...solid(label, x.received), l: 0 }], { ...solid('OB', x.ob), l: 0 }, used, {
      cb: () => ({ ...solid('CB', { kg: left('kg'), kg_fat: left('kg_fat'), kg_snf: left('kg_snf') }), l: 0 }), norm: normPct,
    });
  });

  return [wm, skim, cream, sep, delite, fcm, std, curd, setCurd, smp, ...solidBlocks];
}

export const STG_HEADS = ['Lit', 'Kg', 'Fat %', 'SNF %', 'SP.G', 'Kg Fat', 'Kg SNF'];
const KEYS = ['l', 'kg', 'fat', 'snf', 'sg', 'kg_fat', 'kg_snf'] as const;
const FORMATS = ['0', '0', '0.00', '0.00', '0.0000', '0.000', '0.000'];

/** A Loss/Gain figure (quantity, kg fat or kg SNF) that is past the block's norm: the only ones printed in red. */
export function overNorm(s: StgSection, x: StgLine, k: keyof StgLine): boolean {
  if (k !== 'l' && k !== 'kg' && k !== 'kg_fat' && k !== 'kg_snf') return false;
  const norm = s.disposals.find((r) => r.label === 'CMPDD Norms %')?.kg_fat ?? 0;
  const base = x.label === 'Loss/Gain %' ? 100 : s.receipts.find((r) => r.label === 'Grand Total')?.[k];
  return beyondNorm(x[k], base, norm);
}

export async function buildStgWorkbook(sections: StgSection[], date: string, unionName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('STG', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const thin = { style: 'thin' as const };
  const title = (text: string) => {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, 17);
    row.font = { bold: true, size: 12 };
    row.alignment = { horizontal: 'center' };
  };
  title(unionName);
  title(`SOLID BALANCE DETAILS - ${ddmmyyyy(date)}`);
  for (const s of sections) {
    ws.addRow([]);
    title(`${s.title} - RECEIPT AND DISPOSAL STATEMENT`);
    const head = ws.addRow(['Receipt', ...STG_HEADS, '', 'Disposal', ...STG_HEADS]);
    head.font = { bold: true };
    const rows = [head.number];
    for (let n = 0; n < Math.max(s.receipts.length, s.disposals.length); n += 1) {
      const side = (x?: StgLine) => (x ? [x.label, ...KEYS.map((k) => x[k])] : Array(8).fill(null));
      const row = ws.addRow([...side(s.receipts[n]), null, ...side(s.disposals[n])]);
      FORMATS.forEach((f, c) => { row.getCell(2 + c).numFmt = f; row.getCell(11 + c).numFmt = f; });
      for (const [x, first] of [[s.receipts[n], 2], [s.disposals[n], 11]] as const) {
        if (x?.label.startsWith('Loss/Gain')) KEYS.forEach((k, c) => { if (overNorm(s, x, k)) redFont(row.getCell(first + c)); });
      }
      rows.push(row.number);
    }
    for (const n of rows) for (let c = 1; c <= 17; c += 1) if (c !== 9) ws.getRow(n).getCell(c).border = { top: thin, bottom: thin, left: thin, right: thin };
  }
  [30, 10, 10, 8, 8, 8, 10, 10, 2, 24, 10, 10, 8, 8, 8, 10, 10].forEach((w, c) => { ws.getColumn(c + 1).width = w; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
