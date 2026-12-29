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
  const [days, lossDays, transfers] = await Promise.all([
    loadAckDays(unit, from, to),
    // the loss statement also counts tankers sent straight from the BMCs to another union
    loadAckDays(unit, from, to, 'ack', { direct: true }),
    listTransfers(unit, { from, to }),
  ]);
  // separations are the whole milk process charts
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
    separation: separationAbstract(fromCharts as unknown as SeparationIn[]),
    despatch: despatchAbstract(transfers as unknown as TransferIn[]),
  };
}
