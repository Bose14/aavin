import { postingError } from './stockMessage';
import { supabase } from '../supabase';
import { MfgError, audit } from './mfgStore';
import { buildDashboard } from './stockDashboard';
import { adjustmentRow, countedQty, dailyLedger, type LedgerRaw, type Qty } from './mfgClose';
import { DATE_RE, num } from './common';
import { syncWholeMilkStock } from './mfgAckStock';
import type { Row } from './json';


export async function trackedProducts(unit: string) {
  const [{ data, error }, { data: used, error: ue }] = await Promise.all([
    supabase.from('production_products').select('id, code, name, unit, kind, sort_order, is_active').eq('dairy_unit_id', unit).not('kind', 'is', null).order('sort_order'),
    supabase.from('v_mfg_stock').select('product_id').eq('dairy_unit_id', unit),
  ]);
  if (error) throw new Error(error.message);
  if (ue) throw new Error(ue.message);
  const hasStock = new Set((used ?? []).map((r) => Number(r.product_id)));
  // water is an open supply with no stock: no opening, closing or count, only what each batch used (read from the batch lines)
  // a product that is switched off and never had stock is not listed
  return (data ?? []).filter((p: Row) => p.code !== 'WATER').filter((p: Row) => p.is_active || hasStock.has(Number(p.id))).map((p: Row) => ({ id: Number(p.id), code: p.code as string, name: p.name as string, unit: p.unit as string, kind: p.kind as string }));
}

async function ledgerUpTo(unit: string, date: string): Promise<LedgerRaw[]> {
  const out: LedgerRaw[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('mfg_stock_ledger').select('product_id, entry_date, movement_type, qty_kg, kg_fat, kg_snf, qty_l, qty_nos')
      .eq('dairy_unit_id', unit).lte('entry_date', date).order('id').range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as LedgerRaw[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function getDaily(unit: string, date: string) {
  if (!DATE_RE.test(date)) throw new MfgError('Choose the date.');
  await syncWholeMilkStock(unit);
  const prods = await trackedProducts(unit);
  const rows = dailyLedger(await ledgerUpTo(unit, date), date, prods.map((p) => p.id));
  const { data: close } = await supabase.from('mfg_day_close').select('status').eq('dairy_unit_id', unit).eq('close_date', date).maybeSingle();
  return { date, closed: close?.status === 'confirmed', products: prods.map((p) => ({ ...p, ...rows.find((r) => r.product_id === p.id)! })) };
}

const MAX_DAYS = 92;

/** The product dashboard of the period `from` - `to`. */
export async function getDashboard(unit: string, from: string, to: string) {
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) throw new MfgError('Choose the dates.');
  const start = Date.parse(`${from}T00:00:00Z`);
  const length = Math.round((Date.parse(`${to}T00:00:00Z`) - start) / 86_400_000) + 1;
  if (!(length <= MAX_DAYS)) throw new MfgError(`Choose at most ${MAX_DAYS} days.`);
  const dates = Array.from({ length }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
  await syncWholeMilkStock(unit);
  const products = await trackedProducts(unit);
  return { from, to, ...buildDashboard(await ledgerUpTo(unit, to), products, dates) };
}

/** Day-close sheet: the system's closing figure for each product, with any physical count already entered. */
export async function getClose(unit: string, date: string) {
  const daily = await getDaily(unit, date);
  const { data: close } = await supabase.from('mfg_day_close').select('id, status, remarks').eq('dairy_unit_id', unit).eq('close_date', date).maybeSingle();
  const { data: lines } = close ? await supabase.from('mfg_day_close_lines').select('product_id, physical_qty, diff_qty, reason').eq('close_id', close.id) : { data: [] as Row[] };
  const by = new Map((lines ?? []).map((l: Row) => [Number(l.product_id), l]));
  return {
    date, id: close ? Number(close.id) : null, status: (close?.status ?? 'new') as string, remarks: close?.remarks ?? '',
    lines: daily.products.map((p) => {
      const l = by.get(p.id);
      const system = countedQty(p.unit, p.closing);
      return { product_id: p.id, name: p.name, unit: p.unit, system_qty: system, physical_qty: l?.physical_qty == null ? null : num(l.physical_qty), diff_qty: l?.physical_qty == null ? null : Math.round((num(l.physical_qty) - system) * 1000) / 1000, reason: l?.reason ?? '' };
    }),
  };
}

export async function saveClose(unit: string, userId: string, userName: string, date: string, body: { remarks?: string; lines?: Array<{ product_id: number; physical_qty: number | string | null; reason?: string }> }) {
  const cur = await getClose(unit, date);
  if (cur.status === 'confirmed') throw new MfgError('This day is already closed.');
  let id = cur.id;
  if (!id) {
    const { data, error } = await supabase.from('mfg_day_close').insert({ dairy_unit_id: unit, close_date: date, remarks: String(body.remarks ?? '').slice(0, 300) || null, created_by: Number(userId) }).select('id').single();
    if (error) throw new Error(error.message);
    id = Number(data.id);
    await audit(unit, 'dayclose', id, 'create', null, 'open', userId, userName);
  } else await supabase.from('mfg_day_close').update({ remarks: String(body.remarks ?? '').slice(0, 300) || null }).eq('id', id).eq('dairy_unit_id', unit);
  const given = new Map((body.lines ?? []).map((l) => [Number(l.product_id), l]));
  await supabase.from('mfg_day_close_lines').delete().eq('close_id', id);
  const rows = cur.lines.flatMap((l) => {
    const g = given.get(l.product_id);
    if (!g || g.physical_qty === '' || g.physical_qty == null) return [];
    const phys = num(g.physical_qty);
    if (phys < 0) throw new MfgError(`The physical count of ${l.name} cannot be negative.`);
    return [{ close_id: id, product_id: l.product_id, unit: l.unit, system_qty: l.system_qty, physical_qty: phys, diff_qty: Math.round((phys - l.system_qty) * 1000) / 1000, reason: String(g.reason ?? '').trim().slice(0, 200) || null }];
  });
  if (rows.length > 0) { const { error } = await supabase.from('mfg_day_close_lines').insert(rows); if (error) throw new Error(error.message); }
  return getClose(unit, date);
}

export async function confirmClose(unit: string, userId: string, userName: string, date: string) {
  const cur = await getClose(unit, date);
  if (cur.status === 'confirmed') return { already: true };
  if (!cur.id) throw new MfgError('Save the physical counts first.');
  const { data: open } = await supabase.from('mfg_day_close').select('close_date').eq('dairy_unit_id', unit).eq('status', 'open').lt('close_date', date).limit(1);
  void open;
  const entered = cur.lines.filter((l) => l.physical_qty != null);
  for (const l of entered) if (Math.abs(l.diff_qty ?? 0) > 0.0005 && !String(l.reason ?? '').trim()) throw new MfgError(`Give the reason for the difference in ${l.name}.`);
  const daily = await getDaily(unit, date);
  const ledger = entered.filter((l) => Math.abs(l.diff_qty ?? 0) > 0.0005).map((l) => {
    const p = daily.products.find((x) => x.id === l.product_id)!;
    const stock: Qty = p.closing;
    return adjustmentRow(l.product_id, l.unit, l.diff_qty ?? 0, stock, `Day close ${date}: ${l.reason}`);
  });
  const { error } = await supabase.rpc('mfg_post_doc', { p: { dairy_unit_id: Number(unit), doc_type: 'dayclose', doc_id: cur.id, user_id: Number(userId), user_name: userName, date, ledger } });
  if (error) throw await postingError(unit, error, ledger);
  return { id: cur.id, adjustments: ledger.length };
}
