import { supabase } from '../supabase';
import { MfgError } from './mfgStore';
import { loadAckDays } from './milkAckData';
import { listTransfers } from './transferStore';
import { todayIst } from './common';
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
  return {
    from, to,
    receipts: receiptAbstract(days.flatMap((d) => d.rows) as unknown as ReceiptIn[]),
    bmc_loss: lossAbstract(lossDays.flatMap((d) => d.rows) as unknown as LossIn[]),
    separation: separationAbstract((separations.data ?? []) as unknown as SeparationIn[]),
    despatch: despatchAbstract(transfers as unknown as TransferIn[]),
  };
}
