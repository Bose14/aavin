import ExcelJS from 'exceljs';
import { supabase } from '../supabase';
import { fetchAllPages } from './paging';
import { loadSentByDate } from './transferStore';
import { loadAckDays } from './milkAckData';
import {
  buildLedger, addDays, summariseAckReceipts, typeHeads,
  type BmcReceiptDay, type LedgerDay, type LedgerEntry, type LedgerHead, type LedgerOpening, type MovementType,
} from './productionLedger';

export interface ProductRow { id: number; code: string; name: string; unit: string; sort_order: number }

export async function listProducts(dairyUnitId: string): Promise<ProductRow[]> {
  const { data, error } = await supabase.from('production_products')
    .select('id, code, name, unit, sort_order').eq('dairy_unit_id', dairyUnitId).eq('is_active', true).order('sort_order');
  if (error) throw new Error(error.message);
  return (data ?? []) as ProductRow[];
}

/** Every unit can dispatch raw and skim milk: adds the two to a unit that has no row for them (a row switched off stays off). */
export async function ensureMilkProducts(dairyUnitId: string): Promise<void> {
  const rows = [['WHOLE_MILK', 'Whole Milk'], ['SKIM_MILK', 'Skim Milk']].map(([code, name], i) => ({ dairy_unit_id: dairyUnitId, code, name, unit: 'L', kind: 'ingredient', sort_order: i + 1, is_active: true }));
  const { error } = await supabase.from('production_products').upsert(rows, { onConflict: 'dairy_unit_id,code', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

export async function getProduct(dairyUnitId: string, id: number): Promise<ProductRow | null> {
  const { data, error } = await supabase.from('production_products')
    .select('id, code, name, unit, sort_order').eq('dairy_unit_id', dairyUnitId).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ProductRow | null) ?? null;
}

export async function loadTypes(): Promise<MovementType[]> {
  const { data, error } = await supabase.from('production_movement_types')
    .select('code, direction, label, needs_party, needs_remark, is_auto, sort_order').order('sort_order');
  if (error) throw new Error(error.message);
  return (data ?? []) as MovementType[];
}

/** Milk received from BMCs per day, on the ACKNOWLEDGED quantity (the Milk ACK statement), not the invoice quantity. */
export async function loadBmcReceipts(dairyUnitId: string, from: string, to: string): Promise<Map<string, BmcReceiptDay>> {
  const days = await loadAckDays(dairyUnitId, from, to);
  return summariseAckReceipts(days.flatMap((d) => d.rows));
}

export interface LedgerResult { product: ProductRow; heads: Array<LedgerHead & { code: string }>; opening: LedgerOpening | null; days: LedgerDay[] }

export async function loadLedger(dairyUnitId: string, product: ProductRow, from: string, to: string): Promise<LedgerResult> {
  const heads = typeHeads(await loadTypes(), { wholeMilk: product.code === 'WHOLE_MILK' });
  const headOf = new Map(heads.map((h) => [h.code, h]));
  const { data: op, error: opErr } = await supabase.from('production_ledger_openings')
    .select('as_of, qty').eq('product_id', product.id).maybeSingle();
  if (opErr) throw new Error(opErr.message);
  const opening: LedgerOpening | null = op ? { as_of: String(op.as_of), qty: Number(op.qty) } : null;

  const entries: LedgerEntry[] = [];
  const lo = opening && opening.as_of < from ? opening.as_of : from;
  const { data: lines, error } = await fetchAllPages<{ type_code: string; entry_date: string; qty: number }>((a, b) =>
    supabase.from('production_stock_lines').select('type_code, entry_date, qty')
      .eq('product_id', product.id).eq('status', 'active').lte('entry_date', to).order('id').range(a, b));
  if (error) throw new Error(error.message);
  for (const l of lines ?? []) {
    const h = headOf.get(l.type_code);
    if (h) entries.push({ head_id: h.id, entry_date: String(l.entry_date), qty: Number(l.qty) });
  }
  // Automatic columns come from the app, not from typed lines.
  const bmc = headOf.get('BMC_RECEIPT');
  if (bmc) {
    const rec = await loadBmcReceipts(dairyUnitId, lo, to);
    for (const [date, r] of rec) entries.push({ head_id: bmc.id, entry_date: date, qty: r.litres });
  }
  const out = headOf.get('DAIRY_TRANSFER');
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
