import { supabase } from '../supabase';
import { MfgError } from './mfgStore';
import { loadAckDays } from './milkAckData';
import { listTransfers } from './transferStore';
import { todayIst } from './common';
import { separationView } from './processChart';
import type { ProcInput, ProcResult } from './processChart';
import { despatchAbstract, financialYear, lossAbstract, receiptAbstract, separationAbstract, type Audit, type LossIn, type ReceiptIn, type SeparationIn, type TransferIn } from './auditReports';

export async function getAudit(unit: string, year: number): Promise<Audit> {
  const today = todayIst();
  if (!Number.isInteger(year) || year < 2000 || `${year}-04-01` > today) throw new MfgError('Choose a financial year.');
  const { from, to } = financialYear(year, today);
  const [days, lossDays, separations, transfers] = await Promise.all([
    loadAckDays(unit, from, to),
    // the loss statement also counts tankers sent straight from the BMCs to another union
    loadAckDays(unit, from, to, 'ack', { direct: true }),
    supabase.from('mfg_separations').select('entry_date, status, milk_l, milk_kg_fat, milk_kg_snf, cream_l, cream_kg_fat, cream_kg_snf, skim_l, skim_kg_fat, skim_kg_snf')
      .eq('dairy_unit_id', unit).eq('status', 'confirmed').gte('entry_date', from).lte('entry_date', to).order('entry_date').limit(5000),
    listTransfers(unit, { from, to }),
  ]);
  if (separations.error) throw new Error(separations.error.message);
  // whole milk process charts (the separations made with process templates) count as separations too
  const [charts, prods] = await Promise.all([
    supabase.from('mfg_process_charts').select('entry_date, status, product_id, input, result').eq('dairy_unit_id', unit).eq('status', 'confirmed').gte('entry_date', from).lte('entry_date', to).order('entry_date').limit(5000),
    supabase.from('production_products').select('id, code').eq('dairy_unit_id', unit),
  ]);
  if (charts.error) throw new Error(charts.error.message);
  if (prods.error) throw new Error(prods.error.message);
  const code = new Map((prods.data ?? []).map((p) => [Number(p.id), String(p.code)]));
  const fromCharts = (charts.data ?? []).flatMap((c) => {
    const v = separationView(c.input as ProcInput, c.result as ProcResult, (id) => code.get(id), code.get(Number(c.product_id)));
    return v ? [{ entry_date: String(c.entry_date), status: 'confirmed', ...v }] : [];
  });
  return {
    from, to,
    receipts: receiptAbstract(days.flatMap((d) => d.rows) as unknown as ReceiptIn[]),
    bmc_loss: lossAbstract(lossDays.flatMap((d) => d.rows) as unknown as LossIn[]),
    separation: separationAbstract([...((separations.data ?? []) as unknown as SeparationIn[]), ...(fromCharts as unknown as SeparationIn[])]),
    despatch: despatchAbstract(transfers as unknown as TransferIn[]),
  };
}
