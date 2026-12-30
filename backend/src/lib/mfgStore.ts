import { supabase } from '../supabase';
import {
  calculateChart, DEFAULT_CHART_SETTINGS,
  type ChartHeader, type ChartLineInput, type ChartResult, type ChartSettings,
} from './prepChart';
import { DATE_RE, num } from './common';
import { at } from './json';
import type { Row } from './json';

export class MfgError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}


export interface MfgSettings extends ChartSettings {
  ok_band_pct: number; self_approve: boolean; approver_user_id: string | null; cmpdd_loss_norm_pct: number;
}

export async function getSettings(dairyUnitId: string): Promise<MfgSettings> {
  const { data, error } = await supabase.from('mfg_settings').select('*').eq('dairy_unit_id', dairyUnitId).maybeSingle();
  if (error) throw new Error(error.message);
  return {
    sg_a: num(data?.sg_a ?? DEFAULT_CHART_SETTINGS.sg_a), sg_b: num(data?.sg_b ?? DEFAULT_CHART_SETTINGS.sg_b),
    sg_div: num(data?.sg_div ?? DEFAULT_CHART_SETTINGS.sg_div), cream_snf_div: num(data?.cream_snf_div ?? DEFAULT_CHART_SETTINGS.cream_snf_div),
    ok_band_pct: num(data?.ok_band_pct ?? 0.1), cmpdd_loss_norm_pct: num(data?.cmpdd_loss_norm_pct ?? 0.5), self_approve: data?.self_approve ?? true,
    approver_user_id: data?.approver_user_id != null ? String(data.approver_user_id) : null,
  };
}

export interface TemplateIngredient {
  product_id: number; code: string; name: string; role: 'balancing' | 'free'; qty_uom: 'L' | 'kg';
  sg_mode: 'formula' | 'fixed'; fixed_sg: number | null; snf_mode: 'entered' | 'cream_formula';
  default_fat_pct: number | null; default_snf_pct: number | null;
}
export interface Template {
  id: number; product_id: number; product_name: string; batch_sg: number; target_fat_pct: number; target_snf_pct: number;
  allowance_factor: number; balancing_product_id: number; ingredients: TemplateIngredient[];
}

export async function listTemplates(dairyUnitId: string): Promise<Template[]> {
  const { data: tpls, error } = await supabase.from('product_templates')
    .select('id, product_id, batch_sg, target_fat_pct, target_snf_pct, allowance_factor, balancing_product_id')
    .eq('dairy_unit_id', dairyUnitId).eq('is_active', true).order('id');
  if (error) throw new Error(error.message);
  if (!tpls || tpls.length === 0) return [];
  const { data: ings, error: ie } = await supabase.from('product_template_ingredients')
    .select('template_id, product_id, role, qty_uom, sg_mode, fixed_sg, snf_mode, default_fat_pct, default_snf_pct, sort_order')
    .in('template_id', tpls.map((t) => t.id));
  if (ie) throw new Error(ie.message);
  const ids = [...new Set([...tpls.map((t) => t.product_id), ...(ings ?? []).map((i) => i.product_id)])];
  const { data: prods, error: pe } = await supabase.from('production_products').select('id, code, name').in('id', ids);
  if (pe) throw new Error(pe.message);
  const prod = new Map((prods ?? []).map((p) => [Number(p.id), p]));
  return tpls.map((t) => ({
    id: Number(t.id), product_id: Number(t.product_id), product_name: prod.get(Number(t.product_id))?.name ?? '',
    batch_sg: num(t.batch_sg), target_fat_pct: num(t.target_fat_pct), target_snf_pct: num(t.target_snf_pct),
    allowance_factor: num(t.allowance_factor), balancing_product_id: Number(t.balancing_product_id),
    ingredients: (ings ?? []).filter((i) => Number(i.template_id) === Number(t.id)).sort((x, y) => x.sort_order - y.sort_order).map((i) => ({
      product_id: Number(i.product_id), code: prod.get(Number(i.product_id))?.code ?? '', name: prod.get(Number(i.product_id))?.name ?? '',
      role: i.role, qty_uom: i.qty_uom, sg_mode: i.sg_mode, fixed_sg: i.fixed_sg != null ? num(i.fixed_sg) : null, snf_mode: i.snf_mode,
      default_fat_pct: i.default_fat_pct != null ? num(i.default_fat_pct) : null, default_snf_pct: i.default_snf_pct != null ? num(i.default_snf_pct) : null,
    })),
  }));
}

export async function audit(dairyUnitId: string, docType: string, docId: number | string, action: string, from: string | null, to: string | null, userId: string, userName: string, details?: unknown) {
  await supabase.from('mfg_audit_log').insert({
    dairy_unit_id: dairyUnitId, doc_type: docType, doc_id: Number(docId), action, from_status: from, to_status: to,
    details: details ?? null, user_id: Number(userId), user_name: userName,
  });
}

// ---- Production requests -------------------------------------------------------------------------------------------

export async function listRequests(dairyUnitId: string) {
  const { data, error } = await supabase.from('production_requests')
    .select('id, request_no, request_date, product_id, qty_requested, uom, team, remarks, status, acknowledged_at, created_at, production_products(name)')
    .eq('dairy_unit_id', dairyUnitId).order('id', { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  // the chart and batch of each request, so one dialog can carry the request through every step
  const ids = (data ?? []).map((r: Row) => Number(r.id));
  const chartOf = new Map<number, { id: number; status: string }>();
  const batchOf = new Map<number, number>();
  if (ids.length > 0) {
    const { data: charts, error: ce } = await supabase.from('prep_charts').select('id, request_id, status').eq('dairy_unit_id', dairyUnitId).in('request_id', ids).neq('status', 'cancelled').order('id');
    if (ce) throw new Error(ce.message);
    for (const c of charts ?? []) chartOf.set(Number(c.request_id), { id: Number(c.id), status: String(c.status) });
    const chartIds = [...chartOf.values()].map((c) => c.id);
    if (chartIds.length > 0) {
      const { data: batches, error: be } = await supabase.from('production_batches').select('id, chart_id').eq('dairy_unit_id', dairyUnitId).in('chart_id', chartIds).order('id');
      if (be) throw new Error(be.message);
      const byChart = new Map((batches ?? []).map((b) => [Number(b.chart_id), Number(b.id)]));
      for (const [rid, c] of chartOf) { const b = byChart.get(c.id); if (b != null) batchOf.set(rid, b); }
    }
  }
  return (data ?? []).map((r: Row) => ({
    ...r, product_name: (Array.isArray(r.production_products) ? r.production_products[0] : r.production_products)?.name ?? '', production_products: undefined,
    chart_id: chartOf.get(Number(r.id))?.id ?? null, chart_status: chartOf.get(Number(r.id))?.status ?? null, batch_id: batchOf.get(Number(r.id)) ?? null,
  }));
}

export async function createRequest(dairyUnitId: string, userId: string, userName: string, body: Record<string, unknown>) {
  const date = String(body.request_date ?? '');
  const team = String(body.team ?? '').trim();
  const qty = num(body.qty_requested);
  if (!DATE_RE.test(date)) throw new MfgError('Choose the request date.');
  if (!team) throw new MfgError('Enter the team that is asking for the milk.');
  if (!(qty > 0)) throw new MfgError('Enter the quantity requested.');
  const templates = await listTemplates(dairyUnitId);
  const t = templates.find((x) => x.product_id === Number(body.product_id));
  if (!t) throw new MfgError('This product has no preparation template yet.');
  const { data, error } = await supabase.from('production_requests').insert({
    dairy_unit_id: dairyUnitId, request_date: date, product_id: t.product_id, qty_requested: qty, uom: 'L', team: team.slice(0, 80),
    remarks: String(body.remarks ?? '').trim().slice(0, 300) || null, requested_by: Number(userId),
    // no acknowledgement step: a new request is ready for its preparation chart straight away
    status: 'acknowledged', acknowledged_by: Number(userId), acknowledged_at: new Date().toISOString(),
  }).select('id, request_no').single();
  if (error) throw new Error(error.message);
  await audit(dairyUnitId, 'request', data.id, 'create', null, 'acknowledged', userId, userName, { qty, team });
  return data;
}

export async function setRequestStatus(dairyUnitId: string, userId: string, userName: string, id: number, to: 'acknowledged' | 'cancelled') {
  const { data: r } = await supabase.from('production_requests').select('id, status').eq('dairy_unit_id', dairyUnitId).eq('id', id).maybeSingle();
  if (!r) throw new MfgError('Request not found', 404);
  const allowed = to === 'acknowledged' ? r.status === 'requested' : r.status === 'requested' || r.status === 'acknowledged';
  if (!allowed) throw new MfgError(`A ${r.status} request cannot be ${to}.`);
  const patch: Record<string, unknown> = { status: to };
  if (to === 'acknowledged') { patch.acknowledged_by = Number(userId); patch.acknowledged_at = new Date().toISOString(); }
  const { error } = await supabase.from('production_requests').update(patch).eq('id', id).eq('dairy_unit_id', dairyUnitId);
  if (error) throw new Error(error.message);
  await audit(dairyUnitId, 'request', id, to, r.status, to, userId, userName);
}

// ---- Preparation charts ---------------------------------------------------------------------------------------------

export interface ChartBody {
  id?: number;
  chart_date?: string; request_id?: number | null; product_id?: number; batch_litres?: number; batch_sg?: number;
  target_fat_pct?: number; target_snf_pct?: number; remarks?: string; version?: number;
  lines?: Array<{ product_id: number; qty_entered?: number | null; fat_pct?: number; snf_pct?: number | null; remarks?: string }>;
}

/** Build the calculation input from the template's rules and the planner's typed values. */
export function buildInputs(template: Template, body: ChartBody): { header: ChartHeader; lines: ChartLineInput[] } {
  const typed = new Map((body.lines ?? []).map((l) => [Number(l.product_id), l]));
  const lines: ChartLineInput[] = [];
  for (const l of body.lines ?? []) {
    if (!template.ingredients.some((i) => i.product_id === Number(l.product_id))) throw new MfgError('An ingredient is not allowed for this product.');
  }
  // The balancing ingredient is always on the chart; the others only where the planner added them
  for (const ing of template.ingredients) {
    const t = typed.get(ing.product_id);
    if (!t && ing.role !== 'balancing') continue;
    lines.push({
      item_id: ing.product_id, code: ing.code, qty_uom: ing.qty_uom,
      qty_entered: ing.role === 'balancing' && t?.qty_entered == null ? null : num(t?.qty_entered),
      fat_pct: num(t?.fat_pct ?? ing.default_fat_pct),
      snf_pct: ing.snf_mode === 'cream_formula' ? null : num(t?.snf_pct ?? ing.default_snf_pct),
      sg_mode: ing.sg_mode, fixed_sg: ing.fixed_sg, snf_mode: ing.snf_mode, is_balancing: ing.role === 'balancing',
    });
  }
  const header: ChartHeader = {
    batch_litres: num(body.batch_litres), batch_sg: num(body.batch_sg) || template.batch_sg,
    target_fat_pct: body.target_fat_pct != null ? num(body.target_fat_pct) : template.target_fat_pct,
    target_snf_pct: body.target_snf_pct != null ? num(body.target_snf_pct) : template.target_snf_pct,
    allowance_factor: template.allowance_factor, ok_band_pct: 0.1,
  };
  return { header, lines };
}

export async function previewChart(dairyUnitId: string, productId: number, body: ChartBody): Promise<ChartResult> {
  const [templates, settings] = await Promise.all([listTemplates(dairyUnitId), getSettings(dairyUnitId)]);
  const template = templates.find((t) => t.product_id === productId);
  if (!template) throw new MfgError('This product has no preparation template yet.');
  const { header, lines } = buildInputs(template, body);
  header.ok_band_pct = settings.ok_band_pct;
  return calculateChart(header, lines, settings);
}

const CHART_COLS = 'id, chart_no, chart_date, request_id, product_id, template_id, batch_litres, batch_sg, target_fat_pct, target_snf_pct, allowance_factor, status, version, prepared_by, approved_by, approved_at, remarks, result, created_at, updated_at';

export async function listCharts(dairyUnitId: string) {
  const { data, error } = await supabase.from('prep_charts').select(`${CHART_COLS}, production_products(name)`)
    .eq('dairy_unit_id', dairyUnitId).order('id', { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  return (data ?? []).map((c: Row) => ({
    ...c, id: Number(c.id), product_id: Number(c.product_id), template_id: c.template_id != null ? Number(c.template_id) : null, request_id: c.request_id != null ? Number(c.request_id) : null, // bigint ids can arrive as strings
    product_name: (Array.isArray(c.production_products) ? c.production_products[0] : c.production_products)?.name ?? '',
    whole_milk_litres: at(c.result, 'balancing_litres') ?? null, status_ok: at(c.result, 'status') ?? null, production_products: undefined, result: undefined,
  }));
}

export async function getChart(dairyUnitId: string, id: number) {
  const { data: c, error } = await supabase.from('prep_charts').select(`${CHART_COLS}, production_products(name)`).eq('dairy_unit_id', dairyUnitId).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) throw new MfgError('Chart not found', 404);
  const { data: lines, error: le } = await supabase.from('prep_chart_lines').select('*, production_products(code, name)').eq('chart_id', id).order('sort_order');
  if (le) throw new Error(le.message);
  return {
    ...c, id: Number(c.id), product_id: Number(c.product_id), template_id: c.template_id != null ? Number(c.template_id) : null, request_id: c.request_id != null ? Number(c.request_id) : null, // bigint ids can arrive as strings
    product_name: (Array.isArray(c.production_products) ? c.production_products[0] : c.production_products)?.name ?? '',
    lines: (lines ?? []).map((l: Row) => ({ ...l, id: Number(l.id), product_id: Number(l.product_id), code: (Array.isArray(l.production_products) ? l.production_products[0] : l.production_products)?.code ?? '', name: (Array.isArray(l.production_products) ? l.production_products[0] : l.production_products)?.name ?? '', production_products: undefined })),
  };
}

/** Create a chart, or update a draft one (optimistic lock on version). The calculation is always redone here. */
export async function saveChart(dairyUnitId: string, userId: string, userName: string, id: number | null, body: ChartBody) {
  if (!body.chart_date || !DATE_RE.test(String(body.chart_date))) throw new MfgError('Choose the chart date.');
  if (!(num(body.batch_litres) > 0)) throw new MfgError('Enter the batch litres.');
  const templates = await listTemplates(dairyUnitId);
  const template = templates.find((t) => t.product_id === Number(body.product_id));
  if (!template) throw new MfgError('This product has no preparation template yet.');
  const settings = await getSettings(dairyUnitId);
  const { header, lines } = buildInputs(template, body);
  header.ok_band_pct = settings.ok_band_pct;
  const result = calculateChart(header, lines, settings);
  if (result.errors.length > 0 && result.lines.every((l) => l.qty_kg === 0)) throw new MfgError(result.errors[0]);
  if (body.request_id != null) {
    const { data: rq } = await supabase.from('production_requests').select('id, product_id').eq('dairy_unit_id', dairyUnitId).eq('id', body.request_id).maybeSingle();
    if (!rq || Number(rq.product_id) !== template.product_id) throw new MfgError('The request does not match this product.');
  }

  const head = {
    chart_date: body.chart_date, request_id: body.request_id ?? null, product_id: template.product_id, template_id: template.id,
    batch_litres: header.batch_litres, batch_sg: header.batch_sg, target_fat_pct: header.target_fat_pct, target_snf_pct: header.target_snf_pct,
    allowance_factor: header.allowance_factor, remarks: String(body.remarks ?? '').trim().slice(0, 300) || null, result,
  };
  let chartId = id;
  let from: string | null = null;
  if (id == null) {
    const { data, error } = await supabase.from('prep_charts').insert({ ...head, dairy_unit_id: dairyUnitId, prepared_by: Number(userId) }).select('id').single();
    if (error) throw new Error(error.message);
    chartId = data.id;
  } else {
    const { data: cur } = await supabase.from('prep_charts').select('id, status, version').eq('dairy_unit_id', dairyUnitId).eq('id', id).maybeSingle();
    if (!cur) throw new MfgError('Chart not found', 404);
    if (cur.status !== 'draft') throw new MfgError('Only a draft chart can be changed.');
    if (body.version != null && Number(body.version) !== cur.version) throw new MfgError('Someone else changed this chart. Reload it and try again.', 409);
    from = cur.status;
    const { data: saved, error } = await supabase.from('prep_charts').update({ ...head, version: cur.version + 1, updated_at: new Date().toISOString() })
      .eq('id', id).eq('dairy_unit_id', dairyUnitId).eq('version', cur.version).select('id');
    if (error) throw new Error(error.message);
    if (!saved?.length) throw new MfgError('Someone else changed this chart. Reload it and try again.', 409);
    await supabase.from('prep_chart_lines').delete().eq('chart_id', id);
  }
  const rows = result.lines.map((l, i) => {
    const t = (body.lines ?? []).find((x) => Number(x.product_id) === Number(l.item_id));
    const ing = template.ingredients.find((x) => x.product_id === Number(l.item_id))!;
    return {
      chart_id: chartId, product_id: Number(l.item_id), qty_entered: l.is_balancing && t?.qty_entered == null ? null : num(t?.qty_entered), qty_uom: ing.qty_uom,
      fat_pct: l.fat_pct, snf_pct: l.snf_pct, sg: l.sg, qty_kg: l.qty_kg, qty_l: l.qty_l, kg_fat: l.kg_fat, kg_snf: l.kg_snf,
      is_balancing: l.is_balancing, remarks: String(t?.remarks ?? '').slice(0, 200) || null, sort_order: i,
    };
  });
  const { error: le } = await supabase.from('prep_chart_lines').insert(rows);
  if (le) throw new Error(le.message);
  await audit(dairyUnitId, 'chart', chartId!, id == null ? 'create' : 'edit', from, 'draft', userId, userName, { whole_milk_litres: result.balancing_litres });
  return { id: chartId!, result };
}

const MOVES: Record<string, { from: string[]; to: string }> = {
  submit: { from: ['draft'], to: 'submitted' },
  approve: { from: ['submitted'], to: 'approved' },
  reopen: { from: ['submitted', 'approved'], to: 'draft' },
  cancel: { from: ['draft', 'submitted', 'approved'], to: 'cancelled' },
};

export async function moveChart(dairyUnitId: string, userId: string, userName: string, id: number, action: string) {
  const move = MOVES[action];
  if (!move) throw new MfgError('Unknown action');
  const { data: c } = await supabase.from('prep_charts').select('id, status, prepared_by, version').eq('dairy_unit_id', dairyUnitId).eq('id', id).maybeSingle();
  if (!c) throw new MfgError('Chart not found', 404);
  if (!move.from.includes(c.status)) throw new MfgError(`A ${c.status} chart cannot be ${action === 'cancel' ? 'cancelled' : action + 'ted'}.`.replace('submitted', 'submitted'));
  if (action === 'approve') {
    const s = await getSettings(dairyUnitId);
    if (!s.self_approve && s.approver_user_id !== String(userId)) throw new MfgError('Only the nominated approver can approve this chart.', 403);
  }
  const patch: Record<string, unknown> = { status: move.to, version: c.version + 1, updated_at: new Date().toISOString() };
  if (action === 'approve') { patch.approved_by = Number(userId); patch.approved_at = new Date().toISOString(); }
  if (action === 'reopen') { patch.approved_by = null; patch.approved_at = null; }
  const { data: moved, error } = await supabase.from('prep_charts').update(patch).eq('id', id).eq('dairy_unit_id', dairyUnitId).eq('version', c.version).select('id');
  if (error) throw new Error(error.message);
  if (!moved?.length) throw new MfgError('Someone else changed this chart. Reload it and try again.', 409);
  await audit(dairyUnitId, 'chart', id, action, c.status, move.to, userId, userName);
  return move.to;
}

/** No posting into a day that has been closed. */
export async function assertDayOpen(unit: string, date: string) {
  const { data } = await supabase.from('mfg_day_close').select('close_date').eq('dairy_unit_id', unit).eq('status', 'confirmed').gte('close_date', date).limit(1);
  if (data && data.length > 0) throw new MfgError(`The day ${date} is already closed. Post it on a later date.`);
}
