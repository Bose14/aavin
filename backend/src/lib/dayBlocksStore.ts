/** Reads the day's saved preparation charts and separations for the two day sheets. */
import { separationView } from './processChart';
import type { ProcInput, ProcResult } from './processChart';
import { supabase } from '../supabase';
import { DATE_RE, num } from './common';
import { MfgError, getChart, getSettings } from './mfgStore';
import { specificGravity } from './prepChart';
import { prepBlocks, sepActBlocks, type ChartSheet, type DayBlocks, type SepSheet } from './dayBlocks';
import { unionName } from './procurementReport';
import type { Row } from './json';

async function head(unit: string, date: string, title: string): Promise<Omit<DayBlocks, 'blocks'>> {
  if (!DATE_RE.test(date)) throw new MfgError('Choose the date.');
  const { data } = await supabase.from('dairy_units').select('name').eq('id', unit).maybeSingle();
  return { date, title, union_name: unionName(String(data?.name ?? '')) };
}

export async function getPrepReport(unit: string, date: string): Promise<DayBlocks> {
  const top = await head(unit, date, 'PREPARATION CHARTS (STD CALCULATION)');
  const { data, error } = await supabase.from('prep_charts').select('id').eq('dairy_unit_id', unit).eq('chart_date', date).neq('status', 'cancelled').order('id').limit(100);
  if (error) throw new Error(error.message);
  const charts = await Promise.all((data ?? []).map(async (r): Promise<ChartSheet> => {
    const c = await getChart(unit, Number(r.id));
    return {
      chart_no: String(c.chart_no), product: String(c.product_name), status: String(c.status), batch_l: num(c.batch_litres), batch_sg: num(c.batch_sg),
      target_fat: num(c.target_fat_pct), target_snf: num(c.target_snf_pct), allowance: num(c.allowance_factor),
      lines: c.lines.map((l: Row) => ({
        name: String(l.name), code: String(l.code), l: l.qty_l === null ? null : num(l.qty_l), sg: l.sg === null ? null : num(l.sg),
        fat: num(l.fat_pct), snf: num(l.snf_pct), kg: num(l.qty_kg), kg_fat: num(l.kg_fat), kg_snf: num(l.kg_snf),
      })),
    };
  }));
  return { ...top, blocks: prepBlocks(charts) };
}

export async function getSepAct(unit: string, date: string): Promise<DayBlocks> {
  const top = await head(unit, date, 'SEPARATION ACT');
  const [settings, { data, error }] = await Promise.all([
    getSettings(unit),
    supabase.from('mfg_separations').select('*').eq('dairy_unit_id', unit).eq('entry_date', date).order('id').limit(100),
  ]);
  if (error) throw new Error(error.message);
  const seps = (data ?? []).map((r: Row): SepSheet => ({
    no: String(r.sep_no ?? `#${r.id}`), status: String(r.status), milk_l: num(r.milk_l), milk_fat: num(r.milk_fat_pct), milk_snf: num(r.milk_snf_pct), skim_l: num(r.skim_l),
    cream: (Array.isArray(r.cream_lots) ? r.cream_lots as Row[] : []).map((c) => ({ l: num(c.litres), fat: num(c.fat_pct) })).filter((c) => c.l > 0),
  }));
  // separations made with the whole milk template of the process charts
  const [{ data: charts, error: ce }, { data: prods, error: pe }] = await Promise.all([
    supabase.from('mfg_process_charts').select('chart_no, status, product_id, input, result').eq('dairy_unit_id', unit).eq('entry_date', date).order('id').limit(100),
    supabase.from('production_products').select('id, code').eq('dairy_unit_id', unit),
  ]);
  if (ce) throw new Error(ce.message);
  if (pe) throw new Error(pe.message);
  const code = new Map((prods ?? []).map((p) => [Number(p.id), String(p.code)]));
  for (const c of charts ?? []) {
    const v = separationView(c.input as ProcInput, c.result as ProcResult, (id) => code.get(id), code.get(Number(c.product_id)));
    if (v) seps.push({ no: String(c.chart_no), status: String(c.status), milk_l: v.milk_l, milk_fat: v.milk_fat_pct, milk_snf: v.milk_snf_pct, skim_l: v.skim_l, cream: [{ l: v.cream_l, fat: v.cream_fat_pct }] });
  }
  return { ...top, blocks: sepActBlocks(seps, (fat, snf) => specificGravity(fat, snf, settings)) };
}
