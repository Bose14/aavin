/** Gathers the day's STG figures from the Delite stock ledger and the production batches. */
import { supabase } from '../supabase';
import { getDaily } from './mfgCloseStore';
import { getSettings } from './mfgStore';
import { getNorms } from './unitNorms';
import type { DailyRow, Qty } from './mfgClose';
import { STOCK_ENTRY_TYPES } from './stockEntryTypes';
import { isCurdMilk } from './curdSachet';
import { SOLIDS, buildStg, type MilkIn, type Named, type Quality, type Sale, type Solid, type SolidCode, type SolidStock, type StgInput } from './stg';
import { unionName } from './procurementReport';

type Product = DailyRow & { id: number; code: string; name: string; kind: string | null };
interface Issue { product_id: number; doc_id: number; qty_kg: number; qty_l: number | null; kg_fat: number; kg_snf: number }

const NONE: Qty = { kg: 0, fat: 0, snf: 0, l: 0, nos: 0 };
const plus = (a: Qty, b: Qty): Qty => ({ kg: a.kg + b.kg, fat: a.fat + b.fat, snf: a.snf + b.snf, l: a.l + b.l, nos: 0 });
const pct = (part: number, kg: number) => (kg ? (part / kg) * 100 : 0);
const quality = (q: Qty): Quality => ({ l: Math.abs(q.l), fat: pct(q.fat, q.kg), snf: pct(q.snf, q.kg) });

const LABELS: Record<string, string> = { DAIRY_TRANSFER: 'TO METRO / UNION', DISPATCH: 'DESPATCH', LAB_SAMPLE: 'LAB SAMPLE' };
/** Movements out of stock that are a line of the sheet (despatches, sales, samples, transfers). */
const PROCESS_LABELS: Record<string, string> = { CONVERSION_OUT: 'PROCESS USE', CONVERSION_IN: 'PROCESS OUTPUT' };
const isDisposal = (type: string) => type === 'CONVERSION_OUT' || type in LABELS || STOCK_ENTRY_TYPES[type]?.direction === 'out';
const labelOf = (type: string) => PROCESS_LABELS[type] ?? LABELS[type] ?? (STOCK_ENTRY_TYPES[type]?.label ?? type).toUpperCase();

export async function getStg(unit: string, date: string) {
  const [daily, settings, names] = await Promise.all([
    getDaily(unit, date),
    getSettings(unit),
    supabase.from('dairy_units').select('name').eq('id', unit).maybeSingle(),
  ]);
  const products = daily.products as unknown as Product[];
  const byCode = (code: string) => products.find((p) => p.code === code);
  const move = (code: string, type: string) => byCode(code)?.moves[type] ?? NONE;
  const opening = (...codes: string[]) => codes.reduce((a, c) => plus(plus(a, byCode(c)?.opening ?? NONE), move(c, 'OPENING')), NONE);
  const disposals = (code: string): Sale[] => Object.entries(byCode(code)?.moves ?? {})
    .filter(([type]) => isDisposal(type)).map(([type, q]) => ({ label: labelOf(type), l: -q.l }));
  const returns = (codes: string[]): Named[] => codes.flatMap((code) => Object.entries(byCode(code)?.moves ?? {})
    .filter(([type]) => STOCK_ENTRY_TYPES[type]?.group === 'return' || type === 'CONVERSION_IN')
    .map(([type, q]) => ({ label: labelOf(type), ...quality(q) })));

  // what each milk product's batches of the day took
  const { data: issued, error } = await supabase.from('mfg_stock_ledger').select('product_id, doc_id, qty_kg, qty_l, kg_fat, kg_snf')
    .eq('dairy_unit_id', unit).eq('entry_date', date).eq('movement_type', 'ISSUE_TO_PRODUCTION').eq('doc_type', 'batch');
  if (error) throw new Error(error.message);
  const issues = (issued ?? []) as unknown as Issue[];
  const batchIds = [...new Set(issues.map((r) => Number(r.doc_id)))];
  const [batches, lines] = batchIds.length
    ? await Promise.all([
      supabase.from('production_batches').select('id, product_id').eq('dairy_unit_id', unit).in('id', batchIds),
      supabase.from('production_batch_lines').select('batch_id, product_id, actual_l').in('batch_id', batchIds),
    ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (batches.error || lines.error) throw new Error((batches.error ?? lines.error)!.message);
  const codeOf = new Map(products.map((p) => [p.id, p.code]));
  const madeIn = new Map((batches.data ?? []).map((b) => [Number(b.id), codeOf.get(Number(b.product_id)) ?? '']));
  const { data: waterProduct, error: we } = await supabase.from('production_products').select('id').eq('dairy_unit_id', unit).eq('code', 'WATER').maybeSingle();
  if (we) throw new Error(we.message);

  const used = (made: string, ...ingredients: string[]): Qty => issues
    .filter((r) => madeIn.get(Number(r.doc_id)) === made && ingredients.includes(codeOf.get(Number(r.product_id)) ?? ''))
    .reduce((a, r) => plus(a, { kg: Math.abs(Number(r.qty_kg)), l: Math.abs(Number(r.qty_l ?? 0)), fat: Math.abs(Number(r.kg_fat)), snf: Math.abs(Number(r.kg_snf)), nos: 0 }), NONE);
  const waterIn = (made: string) => (lines.data ?? [])
    .filter((l) => madeIn.get(Number(l.batch_id)) === made && Number(l.product_id) === Number(waterProduct?.id))
    .reduce((a, l) => a + Number(l.actual_l ?? 0), 0);

  // reconstituted butter is kept as its own product but is butter on the sheet
  const codesOf = (code: SolidCode) => (code === 'BUTTER' ? ['BUTTER', 'BUTTER_RECON'] : [code]);
  const solidOf = (q: Qty): Solid => ({ kg: Math.abs(q.kg), kg_fat: Math.abs(q.fat), kg_snf: Math.abs(q.snf) });
  const PRODUCT_LINES: Array<[string, string]> = [['DELITE', 'DLT MILK'], ['FCM', 'FC.MILK'], ['STD', 'STD.Milk']];
  const solidStock = (code: SolidCode): SolidStock => {
    const codes = codesOf(code);
    const moves = codes.flatMap((c) => Object.entries(byCode(c)?.moves ?? {}));
    return {
      ob: solidOf(opening(...codes)),
      received: solidOf(codes.reduce((a, c) => plus(plus(a, move(c, 'RECEIPT')), move(c, 'CONVERSION_IN')), NONE)),
      used: [
        ...PRODUCT_LINES.map(([made, label]) => ({ label, ...solidOf(used(made, ...codes)) })),
        ...moves.filter(([type]) => isDisposal(type)).map(([type, q]) => ({ label: labelOf(type), ...solidOf(q) })),
      ],
    };
  };
  const solidsIn = (made: string) => Object.fromEntries(SOLIDS.map((x) => [x.code, solidOf(used(made, ...codesOf(x.code)))]));

  const WHOLE = ['WHOLE_MILK', 'MILK_2', 'MILK_3'];
  const milkIn = (code: string): MilkIn => {
    const wm = used(code, ...WHOLE);
    return {
      ob_l: opening(code).l, wm_l: wm.l, wm_snf: pct(wm.snf, wm.kg), skim_l: used(code, 'SKIM_MILK').l, smp_kg: used(code, 'SMP').kg,
      cream_l: used(code, 'CREAM').l, water_l: waterIn(code), filled_l: -move(code, 'PACKING_MILK_OUT').l, others: disposals(code),
      solids: solidsIn(code),
    };
  };

  // pouch curd is Sachet Curd Milk and any other curd the dairy prepares (for example "CURD")
  const POUCH = ['SACHET_CURD', ...products.filter((p) => p.code !== 'SACHET_CURD' && isCurdMilk(p)).map((p) => p.code)];
  const CURDS = [...POUCH, 'TONED_MILK'];
  const pouchUsed = (ingredient: string) => POUCH.reduce((a, c) => plus(a, used(c, ingredient)), NONE);
  const curdMilk = CURDS.reduce((a, c) => plus(a, used(c, 'DELITE', ...WHOLE)), NONE);

  const skimOut = move('SKIM_MILK', 'SEPARATION_OUTPUT');
  const creamOut = move('CREAM', 'SEPARATION_OUTPUT');
  const bmc = plus(move('WHOLE_MILK', 'BMC_RECEIPT'), move('WHOLE_MILK', 'RECEIPT'));

  const input: StgInput = {
    wm: {
      ob: quality(opening('WHOLE_MILK')),
      bmc: { l: bmc.l, kg: bmc.kg, kg_fat: bmc.fat, kg_snf: bmc.snf },
      receipts: returns(['WHOLE_MILK', 'DELITE', 'FCM', 'STD']),
      disposals: disposals('WHOLE_MILK'),
    },
    skim: { ob: quality(opening('SKIM_MILK')), receipts: returns(['SKIM_MILK']), despatch: disposals('SKIM_MILK') },
    cream: { ob: quality(opening('CREAM')), disposals: disposals('CREAM') },
    sep: {
      milk_l: Math.abs(move('WHOLE_MILK', 'SEPARATION_MILK_OUT').l),
      cream_l: creamOut.l, cream_fat: pct(creamOut.fat, creamOut.kg),
      skim_l: skimOut.l, skim_fat: pct(skimOut.fat, skimOut.kg), skim_snf: pct(skimOut.snf, skimOut.kg),
    },
    delite: milkIn('DELITE'), fcm: milkIn('FCM'), std: milkIn('STD'),
    curd: {
      ob_l: opening(...CURDS).l, milk_l: curdMilk.l, wm_l: CURDS.reduce((a, c) => a + used(c, ...WHOLE).l, 0), milk_fat: pct(curdMilk.fat, curdMilk.kg), milk_snf: pct(curdMilk.snf, curdMilk.kg),
      skim_l: CURDS.reduce((a, c) => a + used(c, 'SKIM_MILK').l, 0),
      smp_kg: pouchUsed('SMP').kg,
      cup_smp_kg: used('TONED_MILK', 'SMP').kg,
      water_l: CURDS.reduce((a, c) => a + waterIn(c), 0),
      filled_l: CURDS.reduce((a, c) => a - move(c, 'PACKING_MILK_OUT').l, 0),
      others: CURDS.flatMap(disposals),
      receipts: [...returns(CURDS), ...CURDS.filter((c) => move(c, 'RECEIPT').l).map((c) => ({ label: 'RECEIPT', ...quality(move(c, 'RECEIPT')) }))],
    },
    churn_l: used('BUTTER', 'CREAM').l,
    solids: Object.fromEntries(SOLIDS.map((x) => [x.code, solidStock(x.code)])),
    delite_curd: [
      { label: 'DT.MILK(POUCH CURD)', l: pouchUsed('DELITE').l },
      { label: 'DT.MILK(CUP CURD)', l: used('TONED_MILK', 'DELITE').l },
    ],
    smp: { ob_kg: opening('SMP').kg, received_kg: move('SMP', 'RECEIPT').kg + move('SMP', 'CONVERSION_IN').kg, process_kg: -move('SMP', 'CONVERSION_OUT').kg },
  };

  return {
    date, closed: daily.closed,
    union_name: unionName(String(names.data?.name ?? '')),
    norm_pct: settings.cmpdd_loss_norm_pct,
    // cup curd's own ingredients, so the TS sheet can show it apart from pouch curd
    cup_curd: ((q, w) => ({ l: q.l + w, kg: q.kg + w, kg_fat: q.fat, kg_snf: q.snf }))(used('TONED_MILK', ...products.map((p) => p.code)), waterIn('TONED_MILK')),
    sections: buildStg(input, settings.cmpdd_loss_norm_pct, await getNorms(unit)),
  };
}
