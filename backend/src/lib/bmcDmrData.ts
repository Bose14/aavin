import { supabase } from '../supabase';
import { fetchAllPages } from './paging';
import { loadReceiptDays } from './bmcReceiptsData';
import { loadAckDays } from './milkAckData';
import { buildDmr, collectReceipts, type DmrReport } from './bmcDmr';
import { addDays, one } from './common';

interface ShiftRow { litres: number; avg_fat: number; avg_snf: number; bmcs: { cc_code: number | null } | { cc_code: number | null }[] | null }

/** Loads the BMC DMR loss statement: receipts for the DMR side, Milk Ack for the received side. */
export async function loadDmr(dairyUnitId: string, from: string, to: string): Promise<DmrReport> {
  const [days, receipts, shifts] = await Promise.all([
    // tankers up to the next day carry the last evening's milk; direct dispatches were collected there too
    loadAckDays(dairyUnitId, from, addDays(to, 1), 'dispatch', { direct: true }),
    loadReceiptDays(dairyUnitId, from, to),
    fetchAllPages<ShiftRow>((a, b) =>
      supabase
        .from('portal_milk_shifts')
        .select('id, litres, avg_fat, avg_snf, bmcs!inner(cc_code)')
        .eq('dairy_unit_id', dairyUnitId)
        .gte('collection_date', from)
        .lte('collection_date', to)
        .order('id')
        .range(a, b) as never,
    ),
  ]);
  if (shifts.error) throw new Error(shifts.error.message);
  const quality = (shifts.data ?? []).map((s) => ({
    code: Number(one(s.bmcs)?.cc_code),
    litres: Number(s.litres),
    avg_fat: Number(s.avg_fat ?? 0),
    avg_snf: Number(s.avg_snf ?? 0),
  }));
  return buildDmr(days, collectReceipts(receipts, quality));
}
