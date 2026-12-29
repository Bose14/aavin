/**
 * Process charts of a dairy unit: templates (set on the product being split) and the charts made from them.
 * A chart is saved open, checked against its template, and confirmed to move the stock (document type 'process',
 * posted atomically by mfg_post_doc). The old separation entries (mfg_separations) stay as they are and are listed read-only.
 */
import { supabase } from '../supabase';
import { postingError } from './stockMessage';
import { MfgError, assertDayOpen, audit, getSettings } from './mfgStore';
import { DATE_RE, num } from './common';
import { getNorms } from './unitNorms';
import { procCalc, procRows, type ProcInput, type ProcLineIn, type ProcOutputDef, type ProcUom } from './processChart';
import { stockBalances } from './mfgBatchStore';
import { listSeparations } from './mfgSepStore';
import type { Row } from './json';

const MAX_OUTPUTS = 8;

export interface ProcTemplate { id: number; product_id: number; is_active: boolean; outputs: Array<ProcOutputDef & { name: string; code: string; unit: string }> }

const uomOf = (v: unknown): ProcUom => (v === 'kg' ? 'kg' : 'L');

async function productsOf(unit: string) {
  const { data, error } = await supabase.from('production_products').select('id, code, name, unit, kind').eq('dairy_unit_id', unit);
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((p: Row) => [Number(p.id), { code: String(p.code), name: String(p.name), unit: String(p.unit), kind: p.kind as string | null }]));
}

/** Whole Milk always has its separation template to start with: Skim Milk (what is left) and Cream (typed, SNF from the cream formula). */
async function ensureDefault(unit: string, productId: number, prods: Awaited<ReturnType<typeof productsOf>>) {
  if (prods.get(productId)?.code !== 'WHOLE_MILK') return;
  const { data: have } = await supabase.from('mfg_process_templates').select('id').eq('dairy_unit_id', unit).eq('product_id', productId).maybeSingle();
  if (have) return;
  const by = new Map([...prods].map(([id, p]) => [p.code, id]));
  const skim = by.get('SKIM_MILK'); const cream = by.get('CREAM');
  if (!skim || !cream) return;
  const { data: t, error } = await supabase.from('mfg_process_templates').insert({ dairy_unit_id: unit, product_id: productId, is_active: true }).select('id').single();
  if (error) throw new Error(error.message);
  const { error: oe } = await supabase.from('mfg_process_template_outputs').insert([
    { template_id: t.id, product_id: skim, role: 'balancing', qty_uom: 'L', snf_mode: 'entered', sort_order: 1 },
    { template_id: t.id, product_id: cream, role: 'typed', qty_uom: 'L', snf_mode: 'formula', sort_order: 2 },
  ]);
  if (oe) throw new Error(oe.message);
}

export async function getTemplate(unit: string, productId: number): Promise<ProcTemplate | null> {
  const prods = await productsOf(unit);
  if (!prods.has(productId)) throw new MfgError('Product not found', 404);
  await ensureDefault(unit, productId, prods);
  const { data: t, error } = await supabase.from('mfg_process_templates').select('id, product_id, is_active').eq('dairy_unit_id', unit).eq('product_id', productId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!t) return null;
  const { data: outs, error: oe } = await supabase.from('mfg_process_template_outputs').select('product_id, role, qty_uom, snf_mode, sort_order').eq('template_id', t.id).order('sort_order').order('id');
  if (oe) throw new Error(oe.message);
  return {
    id: Number(t.id), product_id: Number(t.product_id), is_active: !!t.is_active,
    outputs: (outs ?? []).map((o: Row) => {
      const p = prods.get(Number(o.product_id));
      return { product_id: Number(o.product_id), role: o.role === 'balancing' ? 'balancing' : 'typed', qty_uom: uomOf(o.qty_uom), snf_mode: o.snf_mode === 'formula' ? 'formula' : 'entered', name: p?.name ?? '', code: p?.code ?? '', unit: p?.unit ?? 'L' };
    }),
  };
}

/** The products that can be split (an active template), for the chart's product list. Whole Milk is created first if it has none. */
export async function listProcessProducts(unit: string) {
  const prods = await productsOf(unit);
  for (const [id, p] of prods) if (p.code === 'WHOLE_MILK') await ensureDefault(unit, id, prods);
  const { data: ts, error } = await supabase.from('mfg_process_templates').select('id, product_id').eq('dairy_unit_id', unit).eq('is_active', true);
  if (error) throw new Error(error.message);
  const out = [];
  for (const t of ts ?? []) {
    const full = await getTemplate(unit, Number(t.product_id));
    if (full && full.is_active && full.outputs.length > 0) out.push({ product_id: full.product_id, name: prods.get(full.product_id)?.name ?? '', unit: prods.get(full.product_id)?.unit ?? 'L', outputs: full.outputs });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Saves the template of a product. An empty list of outputs switches the template off. */
export async function saveTemplate(unit: string, userId: string, userName: string, productId: number, body: Record<string, unknown>) {
  const prods = await productsOf(unit);
  if (!prods.has(productId)) throw new MfgError('Product not found', 404);
  const list = (Array.isArray(body.outputs) ? body.outputs : []).slice(0, MAX_OUTPUTS + 1) as Array<Record<string, unknown>>;
  if (list.length > MAX_OUTPUTS) throw new MfgError(`A template has at most ${MAX_OUTPUTS} products obtained.`);
  const outs = list.map((o, n) => ({
    product_id: Number(o.product_id), role: o.role === 'balancing' ? 'balancing' : 'typed', qty_uom: uomOf(o.qty_uom), snf_mode: o.snf_mode === 'formula' ? 'formula' : 'entered', sort_order: n + 1,
  }));
  if (outs.length > 0) {
    if (outs.some((o) => !prods.has(o.product_id))) throw new MfgError('Choose the products obtained.');
    if (new Set(outs.map((o) => o.product_id)).size !== outs.length) throw new MfgError('A product can be obtained only once.');
    if (outs.some((o) => o.product_id === productId)) throw new MfgError('The product cannot be obtained from itself.');
    if (outs.filter((o) => o.role === 'balancing').length !== 1) throw new MfgError('Mark exactly one product as the balancing one (what is left).');
    if (outs.length < 2) throw new MfgError('Add at least one more product besides the balancing one.');
  }
  const { data: cur, error: ce } = await supabase.from('mfg_process_templates').select('id').eq('dairy_unit_id', unit).eq('product_id', productId).maybeSingle();
  if (ce) throw new Error(ce.message);
  let id = cur ? Number(cur.id) : 0;
  if (!cur) {
    if (outs.length === 0) return { id: 0, active: false };
    const { data, error } = await supabase.from('mfg_process_templates').insert({ dairy_unit_id: unit, product_id: productId, is_active: true }).select('id').single();
    if (error) throw new Error(error.message);
    id = Number(data.id);
  } else {
    const { error } = await supabase.from('mfg_process_templates').update({ is_active: outs.length > 0, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) throw new Error(error.message);
  }
  if (outs.length > 0 || cur) {
    const { error: de } = await supabase.from('mfg_process_template_outputs').delete().eq('template_id', id);
    if (de) throw new Error(de.message);
    if (outs.length > 0) {
      const { error } = await supabase.from('mfg_process_template_outputs').insert(outs.map((o) => ({ ...o, template_id: id })));
      if (error) throw new Error(error.message);
    }
  }
  await audit(unit, 'process_template', id, 'save', null, null, userId, userName, { product_id: productId, outputs: outs.length });
  return { id, active: outs.length > 0 };
}

/** What is in stock of the product being split: the quantity and its fat / SNF %, to fill the chart. */
export async function processDefaults(unit: string, productId: number) {
  const b = (await stockBalances(unit)).find((r) => r.product_id === productId);
  const litres = b?.unit === 'L';
  return {
    qty: b ? (litres ? b.qty_l : b.qty_kg) : 0, uom: litres ? 'L' : 'kg',
    fat_pct: b && b.qty_kg > 0 ? Math.round(b.fat_pct * 100) / 100 : null, snf_pct: b && b.qty_kg > 0 ? Math.round(b.snf_pct * 100) / 100 : null,
  };
}

const inputOf = (b: Record<string, unknown>, uom: ProcUom): ProcInput => ({ qty: num(b.qty), uom, fat_pct: num(b.fat_pct), snf_pct: num(b.snf_pct) });
const linesOf = (v: unknown): ProcLineIn[] => (Array.isArray(v) ? v : []).slice(0, MAX_OUTPUTS).map((x) => {
  const o = (x ?? {}) as Record<string, unknown>;
  const blank = (k: string) => (o[k] == null || o[k] === '' ? null : num(o[k]));
  return { product_id: Number(o.product_id), qty: num(o.qty), fat_pct: blank('fat_pct'), snf_pct: blank('snf_pct') };
});

async function prepare(unit: string, body: Record<string, unknown>) {
  const productId = Number(body.product_id);
  const t = await getTemplate(unit, productId);
  if (!t || !t.is_active || t.outputs.length === 0) throw new MfgError('This product has no process template. Set one on the product in Products.');
  const prods = await productsOf(unit);
  const uom: ProcUom = prods.get(productId)?.unit === 'L' ? 'L' : 'kg';
  const input = inputOf((body.input ?? {}) as Record<string, unknown>, uom);
  const lines = linesOf(body.lines);
  const result = procCalc(input, t.outputs, lines, await getSettings(unit), (await getNorms(unit)).process_loss_tolerance_pct);
  return { t, input, lines, result, source: prods.get(productId)! };
}

export async function previewProcess(unit: string, body: Record<string, unknown>) { return (await prepare(unit, body)).result; }

export async function listProcessCharts(unit: string) {
  const [{ data, error }, old, prods] = await Promise.all([
    supabase.from('mfg_process_charts').select('id, chart_no, entry_date, product_id, status, input, result, remarks').eq('dairy_unit_id', unit).order('id', { ascending: false }).limit(300),
    listSeparations(unit), productsOf(unit),
  ]);
  if (error) throw new Error(error.message);
  const rows = (data ?? []).map((r: Row) => ({
    kind: 'process' as const, id: Number(r.id), no: String(r.chart_no), entry_date: String(r.entry_date), product_name: prods.get(Number(r.product_id))?.name ?? '', status: String(r.status),
    qty: num((r.input as Row | null)?.qty), uom: prods.get(Number(r.product_id))?.unit === 'L' ? 'Lit' : 'KG', result_status: String((r.result as Row | null)?.status ?? ''), remarks: (r.remarks as string | null) ?? null,
  }));
  // separations entered before process charts: shown for reference, changed nowhere
  const legacy = old.map((r: Row) => ({
    kind: 'legacy' as const, id: Number(r.id), no: String(r.sep_no), entry_date: String(r.entry_date), product_name: 'Whole Milk', status: String(r.status), qty: num(r.milk_l), uom: 'Lit', result_status: '', remarks: (r.remarks as string | null) ?? null,
  }));
  return [...rows, ...legacy].sort((a, b) => (a.entry_date === b.entry_date ? b.id - a.id : a.entry_date < b.entry_date ? 1 : -1));
}

export async function getProcessChart(unit: string, id: number) {
  const { data: c, error } = await supabase.from('mfg_process_charts').select('*').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) throw new MfgError('Chart not found', 404);
  const t = await getTemplate(unit, Number(c.product_id));
  return { id: Number(c.id), no: String(c.chart_no), entry_date: String(c.entry_date), product_id: Number(c.product_id), status: String(c.status), input: c.input, lines: c.lines, result: c.result, remarks: c.remarks ?? '', template: t };
}

export async function saveProcessChart(unit: string, userId: string, userName: string, id: number | null, body: Record<string, unknown>) {
  if (!DATE_RE.test(String(body.entry_date ?? ''))) throw new MfgError('Choose the date.');
  const p = await prepare(unit, body);
  if (p.result.errors.length > 0) throw new MfgError(p.result.errors[0]);
  const row = {
    dairy_unit_id: unit, entry_date: body.entry_date, product_id: Number(body.product_id), template_id: p.t.id, input: p.input, lines: p.lines, result: p.result,
    remarks: String(body.remarks ?? '').trim().slice(0, 300) || null,
  };
  if (id) {
    const { data: cur } = await supabase.from('mfg_process_charts').select('status').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
    if (!cur) throw new MfgError('Chart not found', 404);
    if (cur.status !== 'open') throw new MfgError('A confirmed chart cannot be changed.');
    const { error } = await supabase.from('mfg_process_charts').update(row).eq('id', id).eq('dairy_unit_id', unit);
    if (error) throw new Error(error.message);
    await audit(unit, 'process', id, 'edit', 'open', 'open', userId, userName);
    return { id, result: p.result };
  }
  const { data, error } = await supabase.from('mfg_process_charts').insert({ ...row, created_by: Number(userId) }).select('id').single();
  if (error) throw new Error(error.message);
  await audit(unit, 'process', data.id, 'create', null, 'open', userId, userName);
  return { id: Number(data.id), result: p.result };
}

export async function confirmProcessChart(unit: string, userId: string, userName: string, id: number) {
  const { data: c, error } = await supabase.from('mfg_process_charts').select('*').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) throw new MfgError('Chart not found', 404);
  if (c.status === 'confirmed') return { id, already: true };
  await assertDayOpen(unit, String(c.entry_date));
  const p = await prepare(unit, { product_id: c.product_id, input: c.input, lines: c.lines });
  if (p.result.errors.length > 0) throw new MfgError(p.result.errors[0]);
  const rows = procRows(String(c.chart_no), Number(c.product_id), p.source.code, p.result);
  const { error: pe } = await supabase.rpc('mfg_post_doc', { p: { dairy_unit_id: Number(unit), doc_type: 'process', doc_id: id, user_id: Number(userId), user_name: userName, date: String(c.entry_date), ledger: rows } });
  if (pe) throw await postingError(unit, pe, rows);
  return { id };
}
