/** Gathers the day's figures of the Milk Details & Disposal Account from the entries already made in the app. */
import { supabase } from '../supabase';
import { getNorms } from './unitNorms';
import { DATE_RE, num } from './common';
import { MfgError } from './mfgStore';
import { getClose, getDaily } from './mfgCloseStore';
import { loadAckDays } from './milkAckData';
import { loadReceiptDays } from './bmcReceiptsData';
import { listTransfers } from './transferStore';
import { getEntries } from './milkRecEntries';
import { countedQty, type DailyRow } from './mfgClose';
import { unionName } from './procurementReport';
import type { AckDay, AckRow } from './milkAck';
import { BULK_LINES, GROUPS, VARIANTS, buildMilkRec, type Group, type MilkRecInput, type Part, type Sale, type Tanker } from './milkRec';

type Product = DailyRow & { id: number; code: string; unit: string };

/** Each tanker's BMC lines of the day added up: the acknowledged figures, or the invoice where there is none yet. */
export function tankersOf(days: AckDay[]): Tanker[] {
  const out: Tanker[] = [];
  let lines: AckRow[] = [];
  const flush = () => {
    if (!lines.length) return;
    const of = (r: AckRow) => (r.acked ? { qty: r.ack_qty ?? 0, fat: r.ack_lit_fat ?? 0, snf: r.ack_lit_snf ?? 0 } : { qty: r.qty, fat: r.lit_fat, snf: r.lit_snf });
    const t = lines.map(of).reduce((a, x) => ({ qty: a.qty + x.qty, fat: a.fat + x.fat, snf: a.snf + x.snf }));
    out.push({
      tanker: lines[0].tanker, inv_no: [...new Set(lines.map((r) => r.serial || r.inv_no).filter(Boolean))].join('/'), dest: lines[0].dest,
      qty: t.qty, fat: t.qty ? (t.fat / t.qty) * 100 : 0, snf: t.qty ? (t.snf / t.qty) * 100 : 0,
    });
    lines = [];
  };
  for (const d of days) {
    for (const r of d.rows) {
      if (r.is_total) flush();
      else if (r.kind === 'BMC') lines.push(r);
    }
    flush();
  }
  return out;
}

const sentLitres = (days: AckDay[]) => days.flatMap((d) => d.rows).filter((r) => !r.is_total && r.kind === 'BMC').reduce((a, r) => a + r.qty, 0);
const istHour = (at: string) => new Date(Date.parse(at) + 330 * 60000).getUTCHours();

/** Pouches and litres loaded for marketing on the day, by variant: before noon is the morning shift. */
async function loads(unit: string, date: string, products: Product[]) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const sales: MilkRecInput['sales'] = {};
  const add = (code: string, at: string, sale: Sale) => {
    const s = (sales[code] ??= { morning: { pouches: 0, l: 0 }, evening: { pouches: 0, l: 0 } });
    const shift = istHour(at) < 12 ? s.morning : s.evening;
    shift.pouches += sale.pouches; shift.l += sale.l;
  };
  /** A product on a load is a pouch variant, or bulk milk of a group (shown on the group's main pouch line). */
  const put = (productId: number, qty: number, uom: string, at: string) => {
    const code = byId.get(productId)?.code ?? '';
    const variant = VARIANTS.find((v) => v.code === code);
    if (variant) { add(variant.code, at, { pouches: qty, l: qty * variant.packL }); return; }
    const group = BULK_LINES.find((b) => b.codes.includes(code))?.group;
    const main = group && VARIANTS.find((v) => v.group === group && v.packL === (group === 'STD' ? 0.2 : 0.5));
    if (main && uom === 'l') add(main.code, at, { pouches: 0, l: qty });
  };

  const { data: trips, error } = await supabase.from('mfg_vehicle_trips').select('id, entered_at, stage')
    .eq('dairy_unit_id', unit).eq('entry_date', date).eq('direction', 'dispatch').neq('stage', 'cancelled');
  if (error) throw new Error(error.message);
  const enteredAt = new Map((trips ?? []).map((t) => [Number(t.id), String(t.entered_at)]));
  if (enteredAt.size) {
    const { data: items, error: ie } = await supabase.from('mfg_vehicle_trip_items').select('trip_id, product_id, qty, uom').in('trip_id', [...enteredAt.keys()]);
    if (ie) throw new Error(ie.message);
    for (const it of items ?? []) put(Number(it.product_id), num(it.qty), String(it.uom), enteredAt.get(Number(it.trip_id))!);
  }

  const [templates, dispatches] = await Promise.all([
    supabase.from('mfg_pack_templates').select('id, pack_product_id').eq('dairy_unit_id', unit),
    supabase.from('mfg_dispatches').select('template_id, pouches, created_at').eq('dairy_unit_id', unit).eq('entry_date', date),
  ]);
  if (templates.error || dispatches.error) throw new Error((templates.error ?? dispatches.error)!.message);
  const packOf = new Map((templates.data ?? []).map((t) => [Number(t.id), Number(t.pack_product_id)]));
  for (const d of dispatches.data ?? []) put(packOf.get(Number(d.template_id)) ?? 0, num(d.pouches), 'nos', String(d.created_at));
  return sales;
}

export async function getMilkRec(unit: string, date: string) {
  if (!DATE_RE.test(date)) throw new MfgError('Choose the date.');
  const [daily, close, days, withDirect, receiptDays, transfers, names, typed] = await Promise.all([
    getDaily(unit, date),
    getClose(unit, date),
    loadAckDays(unit, date, date),
    loadAckDays(unit, date, date, 'ack', { direct: true }),
    loadReceiptDays(unit, date, date),
    listTransfers(unit, { from: date, to: date }),
    supabase.from('dairy_units').select('name').eq('id', unit).maybeSingle(),
    getEntries(unit, date),
  ]);
  const products = daily.products as unknown as Product[];
  const byCode = new Map(products.map((p) => [p.code, p]));
  const counts = new Map(close.lines.map((l) => [l.product_id, l.physical_qty]));

  const receipts = tankersOf(days);
  const own = new Set(receipts.map((t) => `${t.tanker}|${t.inv_no}`));

  const litres = (code: string, type: string) => byCode.get(code)?.moves[type]?.l ?? 0;
  const moved = (codes: string[], types: string[]) => codes.reduce((a, c) => a + types.reduce((b, t) => b + litres(c, t), 0), 0);

  const bulk = BULK_LINES.map((b) => {
    const found = b.codes.map((c) => byCode.get(c)).filter((p): p is Product => !!p);
    const counted = found.filter((p) => counts.get(p.id) != null);
    return {
      opening: found.reduce((a, p) => a + p.opening.l + (p.moves.OPENING?.l ?? 0), 0),
      closing: found.reduce((a, p) => a + p.closing.l, 0),
      counted: counted.length ? found.reduce((a, p) => a + num(counts.get(p.id) ?? countedQty(p.unit, p.closing)), 0) : null,
    };
  });
  const packed = Object.fromEntries(VARIANTS.flatMap((v) => {
    const p = byCode.get(v.code);
    return p ? [[v.code, { opening: p.opening.nos + (p.moves.OPENING?.nos ?? 0), closing: num(counts.get(p.id) ?? p.closing.nos) }]] : [];
  }));

  // milk issued to batches, by what was made
  const { data: issued, error } = await supabase.from('mfg_stock_ledger').select('product_id, doc_id, qty_l')
    .eq('dairy_unit_id', unit).eq('entry_date', date).eq('movement_type', 'ISSUE_TO_PRODUCTION').eq('doc_type', 'batch');
  if (error) throw new Error(error.message);
  const batchIds = [...new Set((issued ?? []).map((r) => Number(r.doc_id)))];
  const { data: batches, error: be } = batchIds.length
    ? await supabase.from('production_batches').select('id, product_id').eq('dairy_unit_id', unit).in('id', batchIds)
    : { data: [], error: null };
  if (be) throw new Error(be.message);
  const codeOf = new Map(products.map((p) => [p.id, p.code]));
  const madeIn = new Map((batches ?? []).map((b) => [Number(b.id), codeOf.get(Number(b.product_id)) ?? '']));
  const used = (made: string, codes?: string[]) => (issued ?? [])
    .filter((r) => madeIn.get(Number(r.doc_id)) === made && (!codes || codes.includes(codeOf.get(Number(r.product_id)) ?? '')))
    .reduce((a, r) => a + Math.abs(Number(r.qty_l ?? 0)), 0);

  const account = Object.fromEntries(GROUPS.map((g: Group) => {
    const line = BULK_LINES.findIndex((b) => b.group === g);
    const codes = BULK_LINES[line].codes;
    return [g, {
      silo_ob: bulk[line].opening,
      to_curd: used('SACHET_CURD', codes) + used('TONED_MILK', codes),
      leaky: moved(codes, ['RETURN_LEAKY_MILK']),
      returned: moved(codes, [`RETURN_SACHET_${g === 'DLT' ? 'DELITE' : g}`]),
    }];
  })) as MilkRecInput['account'];

  const part = (code: string, type: string): Part => {
    const q = byCode.get(code)?.moves[type];
    return q && q.kg ? { l: Math.abs(q.l), fat: (q.fat / q.kg) * 100, snf: (q.snf / q.kg) * 100 } : { l: Math.abs(q?.l ?? 0), fat: 0, snf: 0 };
  };
  const kg = (...codes: string[]) => codes.reduce((a, c) => a + (byCode.get(c)?.closing.kg ?? 0), 0);

  const input: MilkRecInput = {
    date,
    union: unionName(String(names.data?.name ?? '')),
    receipts,
    despatch: transfers.filter((t) => (t as { status?: string }).status !== 'rejected').reverse().map((t) => {
      const r = t as typeof t & { vehicle_number?: string; dc_number?: string };
      return { tanker: String(r.vehicle_number ?? ''), inv_no: String(r.dc_number ?? ''), qty: t.sent_qty, fat: t.sent_fat_pct ?? 0, snf: t.sent_snf_pct ?? 0, dest: t.destination_code || t.destination_name };
    }),
    direct: tankersOf(withDirect).filter((t) => !own.has(`${t.tanker}|${t.inv_no}`)),
    dmr_qty: sentLitres(withDirect),
    bmc_cb: receiptDays[0]?.total.act_cb ?? 0,
    bulk,
    packed,
    sales: await loads(unit, date, products),
    account,
    entries: typed.entries,
    used: { curd: used('SACHET_CURD'), khoa: -moved(BULK_LINES.flatMap((b) => b.codes), ['TO_KHOA', 'CONVERSION_OUT']), process: -moved(BULK_LINES.flatMap((b) => b.codes), ['CONVERSION_OUT']), cup_curd: used('TONED_MILK') },
    curd_kg: byCode.get('SACHET_CURD')?.moves.PRODUCTION_OUTPUT?.kg ?? 0,
    butter_kg: kg('BUTTER', 'BUTTER_RECON'),
    smp_kg: kg('SMP'),
    curd_density: (await getNorms(unit)).milkrec_curd_density,
    separation: { milk: part('WHOLE_MILK', 'SEPARATION_MILK_OUT'), cream: part('CREAM', 'SEPARATION_OUTPUT'), skim: part('SKIM_MILK', 'SEPARATION_OUTPUT') },
  };
  return { ...buildMilkRec(input), entries: typed.entries, entries_ready: typed.ready };
}
