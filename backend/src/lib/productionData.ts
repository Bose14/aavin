import ExcelJS from 'exceljs';
import { supabase } from '../supabase';
import { chunk, fetchAllPages } from './paging';
import { loadSentByDate } from './transferStore';
import {
  buildLedger, addDays, summariseReceipts,
  type BmcReceiptDay, type LedgerDay, type LedgerEntry, type LedgerHead, type LedgerOpening,
} from './productionLedger';

export interface ProductRow { id: number; code: string; name: string; unit: string; sort_order: number }

export async function listProducts(dairyUnitId: string): Promise<ProductRow[]> {
  const { data, error } = await supabase.from('production_products')
    .select('id, code, name, unit, sort_order').eq('dairy_unit_id', dairyUnitId).eq('is_active', true).order('sort_order');
  if (error) throw new Error(error.message);
  return (data ?? []) as ProductRow[];
}

export async function getProduct(dairyUnitId: string, id: number): Promise<ProductRow | null> {
  const { data, error } = await supabase.from('production_products')
    .select('id, code, name, unit, sort_order').eq('dairy_unit_id', dairyUnitId).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ProductRow | null) ?? null;
}

export async function loadHeads(productId: number): Promise<LedgerHead[]> {
  const { data, error } = await supabase.from('production_ledger_heads')
    .select('id, kind, name, source, sort_order').eq('product_id', productId).order('sort_order').order('id');
  if (error) throw new Error(error.message);
  return (data ?? []) as LedgerHead[];
}

/** Milk received from BMCs per day (accepted loads only), straight from the app's tanker trips. */
export async function loadBmcReceipts(dairyUnitId: string, from: string, to: string): Promise<Map<string, BmcReceiptDay>> {
  const { data, error } = await fetchAllPages<{ trip_date: string; received_litres: number | null; received_fat_pct: number | null; received_snf_pct: number | null }>((a, b) =>
    supabase.from('tanker_trips')
      .select('trip_date, received_litres, received_fat_pct, received_snf_pct')
      .eq('dairy_unit_id', dairyUnitId).eq('qc_status', 'accepted')
      .gte('trip_date', from).lte('trip_date', to).order('id').range(a, b));
  if (error) throw new Error(error.message);
  return summariseReceipts((data ?? []).map((t) => ({
    date: String(t.trip_date), litres: Number(t.received_litres ?? 0),
    fat_pct: Number(t.received_fat_pct ?? 0), snf_pct: Number(t.received_snf_pct ?? 0),
  })));
}

export interface LedgerResult { product: ProductRow; heads: LedgerHead[]; opening: LedgerOpening | null; days: LedgerDay[] }

export async function loadLedger(dairyUnitId: string, product: ProductRow, from: string, to: string): Promise<LedgerResult> {
  const heads = await loadHeads(product.id);
  const { data: op, error: opErr } = await supabase.from('production_ledger_openings')
    .select('as_of, qty').eq('product_id', product.id).maybeSingle();
  if (opErr) throw new Error(opErr.message);
  const opening: LedgerOpening | null = op ? { as_of: String(op.as_of), qty: Number(op.qty) } : null;

  const entries: LedgerEntry[] = [];
  const headIds = heads.map((h) => h.id);
  const lo = opening && opening.as_of < from ? opening.as_of : from;
  for (const ids of chunk(headIds, 50)) {
    const { data, error } = await fetchAllPages<{ head_id: number; entry_date: string; qty: number }>((a, b) =>
      supabase.from('production_ledger_entries').select('head_id, entry_date, qty')
        .in('head_id', ids).lte('entry_date', to).order('id').range(a, b));
    if (error) throw new Error(error.message);
    for (const e of data ?? []) entries.push({ head_id: e.head_id, entry_date: String(e.entry_date), qty: Number(e.qty) });
  }
  // Automatic columns come from the app, not from typed entries.
  const auto = heads.filter((h) => h.source === 'bmc_receipts');
  if (auto.length) {
    const rec = await loadBmcReceipts(dairyUnitId, lo, to);
    for (const [date, r] of rec) entries.push({ head_id: auto[0].id, entry_date: date, qty: r.litres });
  }
  const out = heads.find((h) => h.source === 'transfers_out');
  if (out) {
    const sent = await loadSentByDate(dairyUnitId, product.id, to);
    for (const [date, qty] of sent) entries.push({ head_id: out.id, entry_date: date, qty });
  }
  const days = buildLedger({ heads, entries: entries.filter((e) => e.entry_date <= to), opening, from, to });
  return { product, heads, opening, days };
}

export interface StatementDay extends BmcReceiptDay {
  date: string; fat_pct: number; snf_pct: number;
  whole_milk_ob: number | null; whole_milk_cb: number | null;
}

export async function loadStatement(dairyUnitId: string, from: string, to: string): Promise<StatementDay[]> {
  const rec = await loadBmcReceipts(dairyUnitId, from, to);
  const products = await listProducts(dairyUnitId);
  const wm = products.find((p) => p.code === 'WHOLE_MILK');
  const ledger = wm ? await loadLedger(dairyUnitId, wm, from, to) : null;
  const byDate = new Map((ledger?.days ?? []).map((d) => [d.date, d]));
  const out: StatementDay[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const r = rec.get(d) ?? { litres: 0, kg_fat: 0, kg_snf: 0, trips: 0 };
    const l = byDate.get(d);
    out.push({
      date: d, ...r,
      fat_pct: r.litres ? Math.round((r.kg_fat / r.litres) * 10000) / 100 : 0,
      snf_pct: r.litres ? Math.round((r.kg_snf / r.litres) * 10000) / 100 : 0,
      whole_milk_ob: ledger && opening(ledger) ? l?.ob ?? null : null,
      whole_milk_cb: ledger && opening(ledger) ? l?.cb ?? null : null,
    });
  }
  return out;
}
const opening = (l: LedgerResult) => l.opening != null;

async function toBuffer(wb: ExcelJS.Workbook): Promise<Buffer> {
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function styleHeader(row: ExcelJS.Row) {
  row.font = { bold: true };
  row.alignment = { wrapText: true, vertical: 'middle' };
}

export async function buildLedgerWorkbook(r: LedgerResult): Promise<Buffer> {
  const rec = r.heads.filter((h) => h.kind === 'receipt');
  const dis = r.heads.filter((h) => h.kind === 'disposal');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(r.product.code.slice(0, 31));
  ws.addRow([`${r.product.name} (${r.product.unit})`]).font = { bold: true, size: 13 };
  styleHeader(ws.addRow(['Date', 'O/B', ...rec.map((h) => h.name), 'Total receipts', ...dis.map((h) => h.name), 'Total disposals', 'C/B']));
  for (const d of r.days) {
    ws.addRow([d.date, d.ob, ...rec.map((h) => d.values[h.id] ?? null), d.total_receipts, ...dis.map((h) => d.values[h.id] ?? null), d.total_disposals, d.cb]);
  }
  ws.getColumn(1).width = 12;
  return toBuffer(wb);
}

export async function buildStatementWorkbook(days: StatementDay[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Daily statement');
  styleHeader(ws.addRow(['Date', 'Loads', 'Milk received (L)', 'Fat %', 'SNF %', 'Fat (kg)', 'SNF (kg)', 'Whole milk O/B (L)', 'Whole milk C/B (L)']));
  for (const d of days) ws.addRow([d.date, d.trips, d.litres, d.fat_pct, d.snf_pct, d.kg_fat, d.kg_snf, d.whole_milk_ob, d.whole_milk_cb]);
  const sum = (k: 'trips' | 'litres' | 'kg_fat' | 'kg_snf') => Math.round(days.reduce((s, d) => s + d[k], 0) * 1000) / 1000;
  const L = sum('litres');
  ws.addRow(['Total', sum('trips'), L, L ? Math.round((sum('kg_fat') / L) * 10000) / 100 : 0, L ? Math.round((sum('kg_snf') / L) * 10000) / 100 : 0, sum('kg_fat'), sum('kg_snf'), null, null]).font = { bold: true };
  ws.getColumn(1).width = 12;
  return toBuffer(wb);
}
