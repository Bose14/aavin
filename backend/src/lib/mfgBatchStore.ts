import { supabase } from '../supabase';
import { postingError } from './stockMessage';
import { MfgError, assertDayOpen, audit, getSettings, listTemplates, type Template } from './mfgStore';
import { STOCK_ENTRY_TYPES } from './stockEntryTypes';
import { actualLine, batchTotals, postingRows, startLine, stockEntry } from './mfgBatch';
import { DATE_RE, num } from './common';
import { syncWholeMilkStock } from './mfgAckStock';
import { at } from './json';
import type { Row } from './json';

/** A joined table comes back as one object or a one-item list: the object either way (null when there is none). */
const one = (v: unknown): Row | null => { const x = Array.isArray(v) ? v[0] : v; return x !== null && typeof x === 'object' ? (x as Row) : null; };

async function batchSettings(unit: string) {
  const { data } = await supabase.from('mfg_settings').select('deviation_tolerance_kg, cmpdd_loss_norm_pct, allow_negative_stock').eq('dairy_unit_id', unit).maybeSingle();
  return { tolerance: num(data?.deviation_tolerance_kg ?? 0.5), norm: num(data?.cmpdd_loss_norm_pct ?? 0.5), allowNegative: Boolean(data?.allow_negative_stock) };
}

// ---- Stock ----------------------------------------------------------------------------------------------------------

export interface StockRow { product_id: number; code: string; name: string; unit: string; kind: string | null; qty_kg: number; qty_l: number; qty_nos: number; kg_fat: number; kg_snf: number; fat_pct: number; snf_pct: number }

export async function stockBalances(unit: string): Promise<StockRow[]> {
  await syncWholeMilkStock(unit);
  const [{ data: prods, error: pe }, { data: bal, error: be }] = await Promise.all([
    supabase.from('production_products').select('id, code, name, unit, kind, sort_order, is_active').eq('dairy_unit_id', unit).not('kind', 'is', null).order('sort_order'),
    supabase.from('v_mfg_stock').select('product_id, qty_kg, kg_fat, kg_snf, qty_l, qty_nos').eq('dairy_unit_id', unit),
  ]);
  if (pe) throw new Error(pe.message);
  if (be) throw new Error(be.message);
  const by = new Map<number, { qty_kg: number; qty_l: number; qty_nos: number; kg_fat: number; kg_snf: number }>();
  for (const r of bal ?? []) {
    const k = Number(r.product_id); const c = by.get(k) ?? { qty_kg: 0, qty_l: 0, qty_nos: 0, kg_fat: 0, kg_snf: 0 };
    c.qty_nos += num(r.qty_nos); c.qty_kg += num(r.qty_kg); c.qty_l += num(r.qty_l); c.kg_fat += num(r.kg_fat); c.kg_snf += num(r.kg_snf); by.set(k, c);
  }
  // a product that is switched off and has no stock is not listed (it can be turned on in Products)
  return (prods ?? []).filter((p) => p.is_active || by.has(Number(p.id))).map((p) => {
    const b = by.get(Number(p.id)) ?? { qty_kg: 0, qty_l: 0, qty_nos: 0, kg_fat: 0, kg_snf: 0 };
    return { product_id: Number(p.id), code: p.code, name: p.name, unit: p.unit, kind: p.kind, ...b, fat_pct: b.qty_kg ? (b.kg_fat / b.qty_kg) * 100 : 0, snf_pct: b.qty_kg ? (b.kg_snf / b.qty_kg) * 100 : 0 };
  });
}

export async function stockLedger(unit: string, productId: number) {
  const { data, error } = await supabase.from('mfg_stock_ledger')
    .select('id, entry_date, qty_kg, kg_fat, kg_snf, qty_l, qty_nos, movement_type, doc_type, doc_id, note, created_at')
    .eq('dairy_unit_id', unit).eq('product_id', productId).order('id', { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  return data ?? [];
}

const MANUAL_TYPES = ['OPENING', 'RECEIPT', 'PHYSICAL_ADJUSTMENT'];
/** Fat and SNF of the sachet milks, used for leaked milk when they are not typed. */
const SACHET_STANDARD: Record<string, [number, number]> = { DELITE: [3.5, 8.5], FCM: [6, 9], STD: [4.5, 8.5] };

export async function addStockEntry(unit: string, userId: string, userName: string, body: Record<string, unknown>, docType = 'manual') {
  const productId = Number(body.product_id);
  const { data: p } = await supabase.from('production_products').select('id, name, code, unit, kind').eq('dairy_unit_id', unit).eq('id', productId).maybeSingle();
  if (!p || !p.kind) throw new MfgError('Choose a product that is tracked in stock.');
  const type = String(body.movement_type ?? '');
  const entryType = STOCK_ENTRY_TYPES[type];
  if (!entryType && !MANUAL_TYPES.includes(type)) throw new MfgError('Choose Opening, Receipt or Adjustment, or a disposal or return.');
  if (!DATE_RE.test(String(body.entry_date ?? ''))) throw new MfgError('Choose the date.');
  // Whole Milk is the milk acknowledged from the tankers: it needs no opening (a count difference is an adjustment)
  if (p.code === 'WHOLE_MILK' && type === 'OPENING') throw new MfgError('Whole Milk comes from the tanker acknowledgements, so it needs no opening. Use Adjustment for a count difference.');
  const qty = num(body.qty);
  // An opening of 0 is allowed for other products
  if (!(qty > 0) && !(type === 'OPENING' && qty === 0 && String(body.qty ?? '').trim() !== '')) throw new MfgError('Enter the quantity.');
  await assertDayOpen(unit, String(body.entry_date));
  const leaky = type === 'RETURN_LEAKY_MILK';
  const standard = leaky ? SACHET_STANDARD[String(p.code)] : undefined;
  if (leaky && !standard) throw new MfgError('Leaky milk returns to the Delite, FCM or STD milk. Choose one of them.');
  const fat = num(body.fat_pct) || (standard?.[0] ?? 0); const snf = num(body.snf_pct) || (standard?.[1] ?? 0);
  if (fat < 0 || fat > 100 || snf < 0 || snf > 100) throw new MfgError('Fat and SNF must be between 0 and 100.');
  // a disposal or return fixes its own direction
  const direction = entryType?.direction ?? (body.direction === 'out' ? 'out' : 'in');
  // Counted items (pouches, crates) are in Nos: no litres, kg, fat or SNF. Everything else is Lit or KG.
  const counted = String(p.unit).toLowerCase() === 'nos';
  if (counted && qty !== Math.round(qty)) throw new MfgError('Enter a whole number of Nos.');
  if (!counted && body.uom === 'nos') throw new MfgError(`${p.name} is not counted in Nos. Choose Lit or KG.`);
  const consumable = p.kind === 'consumable';
  // the unit follows the product: a blank unit means the product's own (Lit, KG or Nos); consumables (film, boards) are weighed or counted, never in litres
  const uom: 'L' | 'kg' = body.uom === 'kg' ? 'kg' : body.uom === 'L' ? 'L' : String(p.unit).toLowerCase() === 'kg' ? 'kg' : 'L';
  if (consumable && !counted && uom === 'L') throw new MfgError(`${p.name} is entered in KG, not Lit.`);
  const sign = direction === 'out' ? -1 : 1;
  const e = counted
    ? { qty_kg: 0, kg_fat: 0, kg_snf: 0, qty_l: null as number | null, qty_nos: sign * qty }
    : consumable ? { qty_kg: sign * qty, kg_fat: 0, kg_snf: 0, qty_l: null as number | null, qty_nos: 0 } // film and the like: weight only
      : { ...stockEntry(uom, qty, fat, snf, direction, await getSettings(unit)), qty_nos: 0 };
  if (direction === 'out' && p.code !== 'WATER') { // Water has no stock: its balance goes negative and shows how much was used
    const bal = (await stockBalances(unit)).find((r) => r.product_id === productId);
    const st = await batchSettings(unit);
    if (counted) { if (!st.allowNegative && (bal?.qty_nos ?? 0) + e.qty_nos < -0.001) throw new MfgError(`Not enough ${p.name} in stock (${Math.round(bal?.qty_nos ?? 0)} Nos available).`); }
    else if (!st.allowNegative && uom === 'L' && !consumable && (bal?.qty_l ?? 0) + (e.qty_l ?? 0) < -0.001) throw new MfgError(`Not enough ${p.name} in stock (${Math.round(bal?.qty_l ?? 0)} Lit available).`);
    else if (!st.allowNegative && (uom !== 'L' || consumable) && (bal?.qty_kg ?? 0) + e.qty_kg < -0.001) throw new MfgError(`Not enough ${p.name} in stock (${Math.round(bal?.qty_kg ?? 0)} KG available).`);
  }
  const { data, error } = await supabase.from('mfg_stock_ledger').insert({
    dairy_unit_id: unit, entry_date: body.entry_date, product_id: productId, qty_kg: e.qty_kg, kg_fat: e.kg_fat, kg_snf: e.kg_snf, qty_l: e.qty_l, qty_nos: e.qty_nos,
    movement_type: type, doc_type: docType, note: String(body.note ?? '').trim().slice(0, 200) || null, created_by: Number(userId),
  }).select('id').single();
  if (error) throw new Error(error.message);
  await audit(unit, 'stock', data.id, 'entry', null, null, userId, userName, { product: p.name, type, direction, qty, uom: counted ? 'nos' : uom });
  return data;
}

/** Stock on hand less what other issued charts have reserved, against what a chart needs. A warning only, never a block. */
/** Stock shortage per chart line, counted in the product's own unit: Lit for litre products (whole milk, skim, cream), KG for the rest. */
export async function availability(unit: string, needs: Array<{ product_id: number; qty_kg: number; qty_l?: number | null }>, excludeChartId?: number | null) {
  const [bal, { data: charts }] = await Promise.all([
    stockBalances(unit),
    supabase.from('prep_charts').select('id').eq('dairy_unit_id', unit).in('status', ['issued', 'in_production']),
  ]);
  const ids = (charts ?? []).map((c) => Number(c.id)).filter((id) => id !== excludeChartId);
  const reservedKg = new Map<number, number>(); const reservedL = new Map<number, number>();
  if (ids.length > 0) {
    const { data: ls } = await supabase.from('prep_chart_lines').select('product_id, qty_kg, qty_l').in('chart_id', ids);
    for (const l of ls ?? []) {
      const k = Number(l.product_id);
      reservedKg.set(k, (reservedKg.get(k) ?? 0) + num(l.qty_kg)); reservedL.set(k, (reservedL.get(k) ?? 0) + num(l.qty_l));
    }
  }
  // water is never short: it has no stock
  const water = bal.find((x) => x.code === 'WATER')?.product_id;
  return needs.filter((n) => n.product_id !== water && (n.qty_kg > 0 || num(n.qty_l) > 0)).map((n) => {
    const b = bal.find((x) => x.product_id === n.product_id);
    const inLitres = String(b?.unit ?? '').toLowerCase() === 'l' && n.qty_l != null;
    const required = inLitres ? num(n.qty_l) : n.qty_kg;
    const onHand = inLitres ? b?.qty_l ?? 0 : b?.qty_kg ?? 0;
    const reserved = (inLitres ? reservedL : reservedKg).get(n.product_id) ?? 0;
    const available = onHand - reserved;
    return { product_id: n.product_id, name: b?.name ?? '', unit: inLitres ? 'Lit' : 'KG', required, on_hand: onHand, reserved, available, short: required > available + 0.001 };
  });
}

// ---- Issue to production --------------------------------------------------------------------------------------------

export async function issueChart(unit: string, userId: string, userName: string, chartId: number, remarks: unknown) {
  const { data: c } = await supabase.from('prep_charts').select('id, status, version').eq('dairy_unit_id', unit).eq('id', chartId).maybeSingle();
  if (!c) throw new MfgError('Chart not found', 404);
  if (c.status !== 'approved') throw new MfgError('Only an approved chart can be issued to production.');
  const { data: issue, error } = await supabase.from('mfg_chart_issues').insert({ chart_id: chartId, issued_by: Number(userId), remarks: String(remarks ?? '').trim().slice(0, 200) || null }).select('id').single();
  if (error) throw new Error(error.message);
  const { data: moved, error: ue } = await supabase.from('prep_charts').update({ status: 'issued', version: c.version + 1, updated_at: new Date().toISOString() })
    .eq('id', chartId).eq('dairy_unit_id', unit).eq('version', c.version).select('id');
  if (ue) throw new Error(ue.message);
  if (!moved?.length) {
    // The chart changed after it was read (for example cancelled at the same moment): take back the issue slip
    const { error: de } = await supabase.from('mfg_chart_issues').delete().eq('id', issue.id);
    if (de) console.error('[mfg] could not remove issue slip', issue.id, de.message);
    throw new MfgError('Someone else changed this chart. Reload it and try again.', 409);
  }
  await audit(unit, 'chart', chartId, 'issue', 'approved', 'issued', userId, userName);
}

export async function acknowledgeIssue(unit: string, userId: string, userName: string, chartId: number) {
  const { data: c } = await supabase.from('prep_charts').select('id').eq('dairy_unit_id', unit).eq('id', chartId).maybeSingle();
  if (!c) throw new MfgError('Chart not found', 404);
  const { data: iss } = await supabase.from('mfg_chart_issues').select('id, acknowledged_at').eq('chart_id', chartId).maybeSingle();
  if (!iss) throw new MfgError('This chart has not been issued.');
  if (iss.acknowledged_at) return;
  const { error: ae } = await supabase.from('mfg_chart_issues').update({ acknowledged_by: Number(userId), acknowledged_at: new Date().toISOString() }).eq('id', iss.id);
  if (ae) throw new Error(ae.message);
  await audit(unit, 'chart', chartId, 'acknowledge-issue', 'issued', 'issued', userId, userName);
}

export async function getIssue(chartId: number) {
  const { data } = await supabase.from('mfg_chart_issues').select('slip_no, issued_at, remarks, acknowledged_at').eq('chart_id', chartId).maybeSingle();
  return data ?? null;
}

// ---- Batch ------------------------------------------------------------------------------------------------------------

const ingredientOf = (t: Template, productId: number) => t.ingredients.find((i) => i.product_id === productId);

export async function startBatch(unit: string, userId: string, userName: string, chartId: number) {
  const { data: c } = await supabase.from('prep_charts').select('id, status, version, product_id, template_id, request_id').eq('dairy_unit_id', unit).eq('id', chartId).maybeSingle();
  if (!c) throw new MfgError('Chart not found', 404);
  if (c.status !== 'issued') throw new MfgError('Issue the chart to production first.');
  const [templates, settings, { data: lines }] = await Promise.all([
    listTemplates(unit), getSettings(unit), supabase.from('prep_chart_lines').select('*').eq('chart_id', chartId).order('sort_order'),
  ]);
  const t = templates.find((x) => x.id === Number(c.template_id));
  if (!t) throw new MfgError('The chart\'s template is no longer active.');
  let team: string | null = null;
  if (c.request_id) team = (await supabase.from('production_requests').select('team').eq('id', c.request_id).maybeSingle()).data?.team ?? null;
  const { data: b, error } = await supabase.from('production_batches').insert({
    dairy_unit_id: unit, chart_id: chartId, product_id: c.product_id, team, started_at: new Date().toISOString(), created_by: Number(userId),
  }).select('id').single();
  if (error) throw new Error(error.message);
  const rows = (lines ?? []).filter((l) => num(l.qty_kg) > 0 || l.is_balancing).map((l, i) => {
    const ing = ingredientOf(t, Number(l.product_id));
    const a = startLine({ is_balancing: l.is_balancing, qty_uom: l.qty_uom, qty_l: num(l.qty_l), qty_entered: num(l.qty_entered) }, { fat_pct: num(l.fat_pct), snf_pct: num(l.snf_pct), sg_mode: ing?.sg_mode ?? 'formula', fixed_sg: ing?.fixed_sg, snf_mode: ing?.snf_mode ?? 'entered' }, settings);
    return {
      batch_id: b.id, product_id: Number(l.product_id), qty_uom: a.qty_uom, is_balancing: l.is_balancing, chart_kg: num(l.qty_kg), chart_l: num(l.qty_l),
      actual_entered: a.entered, fat_pct: num(l.fat_pct), snf_pct: a.snf_pct, sg: a.sg, actual_kg: a.kg, actual_l: a.l, kg_fat: a.kg_fat, kg_snf: a.kg_snf, deviation_kg: a.kg - num(l.qty_kg), sort_order: i,
    };
  });
  const { error: le } = await supabase.from('production_batch_lines').insert(rows);
  if (le) throw new Error(le.message);
  const { error: ce } = await supabase.from('prep_charts').update({ status: 'in_production', version: c.version + 1, updated_at: new Date().toISOString() }).eq('id', chartId).eq('dairy_unit_id', unit);
  if (ce) throw new Error(ce.message);
  await audit(unit, 'batch', b.id, 'start', null, 'open', userId, userName, { chart_id: chartId });
  await audit(unit, 'chart', chartId, 'start-production', 'issued', 'in_production', userId, userName);
  return { id: Number(b.id) };
}

export async function listBatches(unit: string) {
  const { data, error } = await supabase.from('production_batches')
    .select('id, batch_no, chart_id, status, started_at, out_l, loss_fat_pct, loss_snf_pct, production_products(name), prep_charts(chart_no, batch_litres)')
    .eq('dairy_unit_id', unit).order('id', { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  return (data ?? []).map((b: Row) => ({ ...b, id: Number(b.id), product_name: one(b.production_products)?.name ?? '', chart_no: one(b.prep_charts)?.chart_no ?? '', batch_litres: num(one(b.prep_charts)?.batch_litres), production_products: undefined, prep_charts: undefined }));
}

export async function getBatch(unit: string, id: number) {
  const { data: b, error } = await supabase.from('production_batches').select('*, production_products(name), prep_charts(chart_no, chart_date, result)').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!b) throw new MfgError('Batch not found', 404);
  const [{ data: lines }, { data: labs }, st] = await Promise.all([
    supabase.from('production_batch_lines').select('*, production_products(code, name, unit)').eq('batch_id', id).order('sort_order'),
    supabase.from('lab_tests').select('id, stage, fat_pct, snf_pct, sample_qty_l, tested_at').eq('batch_id', id).order('id'),
    batchSettings(unit),
  ]);
  const chart = one(b.prep_charts);
  return {
    ...b, id: Number(b.id), chart_id: Number(b.chart_id), product_name: one(b.production_products)?.name ?? '', chart_no: chart?.chart_no ?? '', chart_date: chart?.chart_date ?? null,
    chart_result: chart?.result ? { result_fat_pct: at(chart.result, 'result_fat_pct'), result_snf_pct: at(chart.result, 'result_snf_pct'), total_kg: at(chart.result, 'total_kg') } : null,
    tolerance_kg: st.tolerance, norm_pct: st.norm, prep_charts: undefined, production_products: undefined,
    lines: (lines ?? []).map((l: Row) => ({ ...l, id: Number(l.id), product_id: Number(l.product_id), code: one(l.production_products)?.code ?? '', name: one(l.production_products)?.name ?? '', production_products: undefined })),
    lab: (labs ?? []).map((x: Row) => ({ ...x, id: Number(x.id) })),
  };
}

export interface BatchBody { team?: string; remarks?: string; started_at?: string; ended_at?: string; lines?: Array<{ product_id: number; actual?: number; fat_pct?: number; snf_pct?: number; reason?: string }> }

export async function saveBatch(unit: string, userId: string, userName: string, id: number, body: BatchBody) {
  const { data: b } = await supabase.from('production_batches').select('id, status, chart_id').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
  if (!b) throw new MfgError('Batch not found', 404);
  if (b.status !== 'open') throw new MfgError('A confirmed batch cannot be changed.');
  const [templates, settings, { data: chart }, { data: cur }] = await Promise.all([
    listTemplates(unit), getSettings(unit), supabase.from('prep_charts').select('template_id').eq('id', b.chart_id).maybeSingle(),
    supabase.from('production_batch_lines').select('*').eq('batch_id', id),
  ]);
  const t = templates.find((x) => x.id === Number(chart?.template_id));
  if (!t) throw new MfgError('The chart\'s template is no longer active.');
  const byProduct = new Map((body.lines ?? []).map((l) => [Number(l.product_id), l]));
  for (const row of cur ?? []) {
    const l = byProduct.get(Number(row.product_id));
    if (!l) continue;
    const ing = ingredientOf(t, Number(row.product_id));
    const entered = l.actual != null ? num(l.actual) : num(row.actual_entered);
    const fat = l.fat_pct != null ? num(l.fat_pct) : num(row.fat_pct);
    const snf = l.snf_pct != null ? num(l.snf_pct) : num(row.snf_pct);
    if (entered < 0 || fat < 0 || fat > 100 || snf < 0 || snf > 100) throw new MfgError('Quantities cannot be negative and fat/SNF must be between 0 and 100.');
    const a = actualLine({ qty_uom: row.qty_uom, qty: entered, fat_pct: fat, snf_pct: snf, sg_mode: ing?.sg_mode ?? 'formula', fixed_sg: ing?.fixed_sg, snf_mode: ing?.snf_mode ?? 'entered' }, settings);
    const { error } = await supabase.from('production_batch_lines').update({
      actual_entered: entered, fat_pct: fat, snf_pct: a.snf_pct, sg: a.sg, actual_kg: a.kg, actual_l: a.l, kg_fat: a.kg_fat, kg_snf: a.kg_snf,
      deviation_kg: a.kg - num(row.chart_kg), reason: String(l.reason ?? '').trim().slice(0, 200) || null,
    }).eq('id', row.id);
    if (error) throw new Error(error.message);
  }
  const { error } = await supabase.from('production_batches').update({
    team: String(body.team ?? '').trim().slice(0, 80) || null, remarks: String(body.remarks ?? '').trim().slice(0, 300) || null,
    started_at: body.started_at || undefined, ended_at: body.ended_at || null,
  }).eq('id', id).eq('dairy_unit_id', unit);
  if (error) throw new Error(error.message);
  await audit(unit, 'batch', id, 'edit', 'open', 'open', userId, userName);
}

export async function addLab(unit: string, userId: string, userName: string, id: number, body: Record<string, unknown>) {
  const { data: b } = await supabase.from('production_batches').select('id, status, product_id').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
  if (!b) throw new MfgError('Batch not found', 404);
  if (b.status !== 'open') throw new MfgError('A confirmed batch cannot take a new test.');
  const stage = body.stage === 'pre' ? 'pre' : 'post';
  const fat = num(body.fat_pct); const snf = num(body.snf_pct); const sample = num(body.sample_qty_l);
  if (!(fat > 0) || fat > 100 || !(snf > 0) || snf > 100) throw new MfgError('Enter the fat and SNF of the sample (between 0 and 100).');
  if (sample < 0) throw new MfgError('The sample quantity cannot be negative.');
  const { data, error } = await supabase.from('lab_tests').insert({
    dairy_unit_id: unit, stage, batch_id: id, product_id: b.product_id, fat_pct: fat, snf_pct: snf, sample_qty_l: sample, tested_by: Number(userId),
  }).select('id').single();
  if (error) throw new Error(error.message);
  await audit(unit, 'batch', id, `lab-${stage}`, null, null, userId, userName, { fat, snf, sample });
  return data;
}

/** Post the batch: validates, works out the numbers, then one database call writes everything. The stock is posted on the date of the preparation chart. */
export async function confirmBatch(unit: string, userId: string, userName: string, id: number, _date?: string) {
  const b = await getBatch(unit, id);
  const date = String(b.chart_date ?? '');
  if (!DATE_RE.test(date)) throw new MfgError('The preparation chart has no date.');
  await assertDayOpen(unit, date);
  if (b.status === 'confirmed') return { id, already: true };
  const settings = await getSettings(unit);
  const st = await batchSettings(unit);
  const lines = b.lines as Row[];
  for (const l of lines) {
    if (Math.abs(num(l.deviation_kg)) > st.tolerance && !String(l.reason ?? '').trim()) throw new MfgError(`Give the reason for the difference in ${l.name} (${Math.round(num(l.deviation_kg))} KG against the chart).`);
  }
  const post = [...(b.lab as Row[])].reverse().find((x) => x.stage === 'post');
  const outFat = post ? num(post.fat_pct) : num(b.chart_result?.result_fat_pct);
  const outSnf = post ? num(post.snf_pct) : num(b.chart_result?.result_snf_pct);
  if (!(outFat > 0) || !(outSnf > 0)) throw new MfgError('There is no fat and SNF for the produced milk. Enter the post-production lab test.');
  const sampleL = (b.lab as Row[]).filter((x) => x.stage === 'post').reduce((a, x) => a + num(x.sample_qty_l), 0);
  const actual = lines.map((l) => ({ sg: num(l.sg), snf_pct: num(l.snf_pct), kg: num(l.actual_kg), l: num(l.actual_l), kg_fat: num(l.kg_fat), kg_snf: num(l.kg_snf) }));
  const t = batchTotals(actual, outFat, outSnf, sampleL, settings);
  const { ledger, old_lines } = postingRows(b.batch_no, Number(b.product_id), lines.map((l) => ({ product_id: Number(l.product_id), unit: l.qty_uom === 'L' ? 'L' : 'Kg', kg: num(l.actual_kg), l: num(l.actual_l), kg_fat: num(l.kg_fat), kg_snf: num(l.kg_snf) })), t);
  // the old Daily Statement ledgers use each product's own unit
  const { data: prods } = await supabase.from('production_products').select('id, unit').in('id', [...new Set([...ledger.map((r) => r.product_id)])]);
  const unitOf = new Map((prods ?? []).map((p) => [Number(p.id), String(p.unit)]));
  for (const o of old_lines) {
    const row = ledger.find((r) => r.product_id === o.product_id && (o.type_code === 'PRODUCTION_OUT' ? r.movement_type === 'ISSUE_TO_PRODUCTION' : o.type_code === 'PRODUCTION_IN' ? r.movement_type === 'PRODUCTION_OUTPUT' : r.movement_type === 'LAB_SAMPLE'));
    if (row) o.qty = Math.round(Math.abs(unitOf.get(o.product_id)?.toLowerCase() === 'l' ? num(row.qty_l) : row.qty_kg) * 1000) / 1000;
  }
  await syncWholeMilkStock(unit, true); // the stock check inside the posting reads the ledger, so bring Whole Milk up to date first
  const { error } = await supabase.rpc('mfg_post_batch', {
    p: {
      dairy_unit_id: Number(unit), batch_id: id, user_id: Number(userId), user_name: userName, date, ledger, old_lines,
      batch: {
        in_kg: t.in_kg, in_kg_fat: t.in_kg_fat, in_kg_snf: t.in_kg_snf, out_kg: t.out_kg, out_l: t.out_l, out_fat_pct: outFat, out_snf_pct: outSnf,
        out_kg_fat: t.out_kg_fat, out_kg_snf: t.out_kg_snf, out_source: post ? 'lab' : 'chart', sample_l: sampleL,
        loss_fat: t.loss_fat, loss_snf: t.loss_snf, loss_fat_pct: t.loss_fat_pct, loss_snf_pct: t.loss_snf_pct, norm_pct: st.norm,
      },
    },
  });
  if (error) throw await postingError(unit, error, ledger);
  return { id, totals: t };
}
