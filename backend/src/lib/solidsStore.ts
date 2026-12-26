/** Gathers the Total Solids Summary for a day, or the month up to that day, and keeps the typed closing stock. */
import { supabase } from '../supabase';
import { DATE_RE, num } from './common';
import { MfgError, assertDayOpen, audit } from './mfgStore';
import { syncWholeMilkStock } from './mfgAckStock';
import { STOCK_ENTRY_TYPES } from './stockEntryTypes';
import { unionName } from './procurementReport';
import { STOCK_LINES, buildSolids, measured, specificGravity, sum, type Amount, type Line } from './solids';

interface Product { id: number; code: string; name: string; kind: string | null }
interface Ledger { product_id: number; entry_date: string; movement_type: string; doc_id: number | null; qty_kg: number; qty_l: number | null; kg_fat: number; kg_snf: number }
interface Closing { entry_date: string; line: string; qty: number; fat_pct: number; snf_pct: number }

const TABLE = 'solids_closing';
/** The table is not there until its migration has been run. */
const missingTable = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205';
const NOT_SET_UP = 'Closing stock entry is not set up yet. The database change for it has to be run first.';

/** Movements inside the plant: they change what is where, not what came in or went out. */
const INTERNAL = ['ISSUE_TO_PRODUCTION', 'PRODUCTION_OUTPUT', 'PACKING_OUTPUT', 'SEPARATION_MILK_OUT', 'SEPARATION_OUTPUT', 'PHYSICAL_ADJUSTMENT', 'DAIRY_TRANSFER', 'CONSUMABLE_USED', 'OPENING', 'CONVERSION_OUT', 'CONVERSION_IN'];
const CURDS: Record<string, string> = { SACHET_CURD: 'Curd', TONED_MILK: 'CUP Curd', BUTTER_MILK: 'Butter Milk', KHOA: 'Khoa' };

const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
const amount = (r: Ledger, sign = 1): Amount => ({ l: sign * Number(r.qty_l ?? 0), kg: sign * Number(r.qty_kg), fat: sign * Number(r.kg_fat), snf: sign * Number(r.kg_snf) });

async function ledgerUpTo(unit: string, date: string): Promise<Ledger[]> {
  const out: Ledger[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('mfg_stock_ledger').select('product_id, entry_date, movement_type, doc_id, qty_kg, qty_l, kg_fat, kg_snf')
      .eq('dairy_unit_id', unit).lte('entry_date', date).order('id').range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as Ledger[]));
    if (!data || data.length < 1000) return out;
  }
}

async function closingOn(unit: string, dates: string[]): Promise<{ rows: Closing[]; ready: boolean }> {
  const { data, error } = await supabase.from(TABLE).select('entry_date, line, qty, fat_pct, snf_pct').eq('dairy_unit_id', unit).in('entry_date', dates);
  if (missingTable(error)) return { rows: [], ready: false };
  if (error) throw new Error(error.message);
  return { rows: (data ?? []) as unknown as Closing[], ready: true };
}

const asStock = (rows: Closing[]): Record<string, Amount> => Object.fromEntries(STOCK_LINES.map((s) => {
  const r = rows.find((x) => x.line === s.key);
  return [s.key, measured(s, Number(r?.qty ?? 0), Number(r?.fat_pct ?? 0), Number(r?.snf_pct ?? 0))];
}));

export async function getSolids(unit: string, date: string, period: string) {
  if (!DATE_RE.test(date)) throw new MfgError('Choose the date.');
  const from = period === 'month' ? `${date.slice(0, 8)}01` : date;
  await syncWholeMilkStock(unit);
  const [ledger, closing, products, names, transfers, destinations] = await Promise.all([
    ledgerUpTo(unit, date),
    closingOn(unit, [dayBefore(from), date]),
    supabase.from('production_products').select('id, code, name, kind').eq('dairy_unit_id', unit),
    supabase.from('dairy_units').select('name').eq('id', unit).maybeSingle(),
    supabase.from('dairy_transfers').select('product_id, destination_id, sent_qty, sent_fat_pct, sent_snf_pct').eq('dairy_unit_id', unit).gte('transfer_date', from).lte('transfer_date', date),
    supabase.from('dairy_destinations').select('id, name'),
  ]);
  const failed = products.error ?? transfers.error ?? destinations.error;
  if (failed) throw new Error(failed.message);
  const product = new Map(((products.data ?? []) as unknown as Product[]).map((p) => [Number(p.id), p]));
  const destination = new Map((destinations.data ?? []).map((d) => [Number(d.id), String(d.name)]));
  const codeOf = (id: number) => product.get(Number(id))?.code ?? '';

  // the book balance stands in for an opening that nobody has typed yet
  const book = (before: string): Record<string, Amount> => Object.fromEntries(STOCK_LINES.map((s) => [s.key,
    sum(ledger.filter((r) => codeOf(r.product_id) === s.code && (r.entry_date < before || (r.movement_type === 'OPENING' && r.entry_date >= from))).map((r) => amount(r)))]));
  const typedOpening = closing.rows.filter((r) => r.entry_date === dayBefore(from));
  const typedClosing = closing.rows.filter((r) => r.entry_date === date);

  const receipts: Line[] = [];
  const despatch: Line[] = [];
  const sales: Line[] = [];
  const curd: Line[] = [];
  const others: Line[] = [];
  const moved = ledger.filter((r) => r.entry_date >= from);
  const batchIds = [...new Set(moved.filter((r) => r.movement_type === 'ISSUE_TO_PRODUCTION').map((r) => Number(r.doc_id)))];
  const [batches, lines] = batchIds.length
    ? await Promise.all([
      supabase.from('production_batches').select('id, product_id').eq('dairy_unit_id', unit).in('id', batchIds),
      supabase.from('production_batch_lines').select('batch_id, product_id, actual_l').in('batch_id', batchIds),
    ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (batches.error || lines.error) throw new Error((batches.error ?? lines.error)!.message);
  const madeIn = new Map((batches.data ?? []).map((b) => [Number(b.id), codeOf(b.product_id)]));

  for (const l of lines.data ?? []) {
    if (codeOf(l.product_id) !== 'WATER') continue;
    const water = Number(l.actual_l ?? 0);
    const a = { l: water, kg: water, fat: 0, snf: 0 };
    receipts.push({ label: 'Receipts - Water for Recon', ...a });
    const into = CURDS[madeIn.get(Number(l.batch_id)) ?? ''];
    if (into) curd.push({ label: into, ...a });
  }

  for (const r of moved) {
    const p = product.get(Number(r.product_id));
    // pouches, film and crates are not milk: milk counts as sold when it is filled
    if (!p || (p.kind !== 'ingredient' && p.kind !== 'milk_variant')) continue;
    const type = r.movement_type;
    if (type === 'ISSUE_TO_PRODUCTION') {
      const into = CURDS[madeIn.get(Number(r.doc_id)) ?? ''];
      if (into) curd.push({ label: into, ...amount(r, -1) });
    } else if (type === 'PACKING_MILK_OUT') {
      const line = STOCK_LINES.find((s) => s.code === p.code);
      sales.push({ label: `Local Sales - ${line?.label ?? p.name}`, ...amount(r, -1) });
    } else if (INTERNAL.includes(type)) {
      continue;
    } else if (type === 'BMC_RECEIPT') {
      receipts.push({ label: 'Receipts from BMCs', ...amount(r) });
    } else if (Number(r.qty_kg) >= 0) {
      const label = type === 'RETURN_WATER_FLUSH' ? 'Water Flush'
        : type !== 'RECEIPT' ? STOCK_ENTRY_TYPES[type]?.label ?? type
          : p.code === 'WHOLE_MILK' ? 'Other Union Milk' : p.code === 'SMP' ? 'Skimmed Milk Powder (SMP)' : p.name;
      receipts.push({ label: `Receipts - ${label}`, ...amount(r) });
    } else if (type === 'TO_KHOA') {
      curd.push({ label: 'Khoa', ...amount(r, -1) });
    } else if (type === 'DISPATCH' || STOCK_ENTRY_TYPES[type]?.group === 'despatch') {
      const to = type === 'DISPATCH' ? 'Vehicle' : STOCK_ENTRY_TYPES[type].label;
      despatch.push({ label: `Despatch - ${to} - ${p.name}`, ...amount(r, -1) });
    } else {
      others.push({ label: `${STOCK_ENTRY_TYPES[type]?.label ?? type.replace(/_/g, ' ')} - ${p.name}`, ...amount(r, -1) });
    }
  }

  // tanker despatches carry their own destination, fat and SNF
  for (const t of transfers.data ?? []) {
    const l = Number(t.sent_qty ?? 0);
    const kg = l * specificGravity(Number(t.sent_fat_pct ?? 0), Number(t.sent_snf_pct ?? 0));
    despatch.push({
      label: `Despatch - ${destination.get(Number(t.destination_id)) ?? 'Other'} - ${product.get(Number(t.product_id))?.name ?? 'Milk'}`,
      l, kg, fat: (kg * Number(t.sent_fat_pct ?? 0)) / 100, snf: (kg * Number(t.sent_snf_pct ?? 0)) / 100,
    });
  }

  const report = buildSolids({
    opening: typedOpening.length ? asStock(typedOpening) : book(from),
    closing: typedClosing.length ? asStock(typedClosing) : null,
    receipts, despatch, sales, curd, others,
  });
  // the book balance at the end of the day, shown beside the entry boxes ("~" sorts after every time of that date)
  const stock = book(`${date}~`);
  return {
    date, from, union_name: unionName(String(names.data?.name ?? '')),
    opening_from: typedOpening.length ? 'entered' : 'book',
    entry_ready: closing.ready,
    closing_entered: typedClosing.length > 0,
    closing_entry: STOCK_LINES.map((s) => {
      const saved = typedClosing.find((r) => r.line === s.key);
      const b = stock[s.key];
      return {
        line: s.key, label: s.label, kg_only: !!s.kgOnly,
        qty: saved ? String(Number(saved.qty)) : '', fat_pct: saved ? String(Number(saved.fat_pct)) : String(s.std?.[0] ?? ''),
        snf_pct: saved ? String(Number(saved.snf_pct)) : String(s.std?.[1] ?? ''), book_qty: Math.round(s.kgOnly ? b.kg : b.l),
      };
    }),
    ...report,
  };
}

/** Saves the day's closing stock: every line together, so a day is never half entered. */
export async function saveSolidsClosing(unit: string, userId: string, userName: string, date: string, body: Record<string, unknown>) {
  if (!DATE_RE.test(date)) throw new MfgError('Choose the date.');
  await assertDayOpen(unit, date);
  const given = Array.isArray(body.lines) ? (body.lines as Array<Record<string, unknown>>) : [];
  const rows = STOCK_LINES.map((s) => {
    const g = given.find((x) => x.line === s.key) ?? {};
    const qty = num(g.qty);
    if (qty < 0) throw new MfgError(`${s.label}: the quantity cannot be negative.`);
    let fat = num(g.fat_pct);
    let snf = num(g.snf_pct);
    if (s.key === 'CREAM' && qty > 0 && !snf) snf = Math.round(((100 - fat) / 11) * 1000) / 1000;
    if (qty > 0) {
      if (fat < s.fat[0] || fat > s.fat[1]) throw new MfgError(`${s.label}: fat ${fat} is outside ${s.fat[0]} to ${s.fat[1]}. Check the value.`);
      if (snf < s.snf[0] || snf > s.snf[1]) throw new MfgError(`${s.label}: SNF ${snf} is outside ${s.snf[0]} to ${s.snf[1]}. Check the value.`);
    } else {
      fat = 0;
      snf = 0;
    }
    return { dairy_unit_id: Number(unit), entry_date: date, line: s.key, qty, fat_pct: fat, snf_pct: snf, updated_by: Number(userId), updated_at: new Date().toISOString() };
  });
  const { error } = await supabase.from(TABLE).upsert(rows, { onConflict: 'dairy_unit_id,entry_date,line' });
  if (missingTable(error)) throw new MfgError(NOT_SET_UP);
  if (error) throw new Error(error.message);
  await audit(unit, TABLE, Number(date.replace(/-/g, '')), 'SAVE', null, null, userId, userName, { date, lines: rows.map((r) => [r.line, r.qty, r.fat_pct, r.snf_pct]) });
  return { ok: true };
}
