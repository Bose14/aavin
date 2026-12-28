import { supabase } from '../supabase';
import { fetchAllPages } from './paging';
import { loadAckDays } from './milkAckData';
import { buildDmrSheet, makePctSource } from './dmrSheet';
import type { DmrSheet } from './dmrSheet';
import { one } from './common';
import type { DmrHistoryRow, PortalEntryRow } from './rows';


/** Loads the DMR statement for a date range: Milk Ack rows plus the BMC fat/SNF (imported periods or the portal's milk data). */
export async function loadDmrSheet(dairyUnitId: string, from: string, to: string): Promise<DmrSheet> {
  const [days, history, entries] = await Promise.all([
    loadAckDays(dairyUnitId, from, to, 'dispatch', { direct: true }),
    supabase
      .from('dmr_history')
      .select('period_from, period_to, bmc_code, qty, fat_lit, snf_lit')
      .eq('dairy_unit_id', dairyUnitId)
      .lte('period_from', to)
      .gte('period_to', from),
    fetchAllPages<PortalEntryRow>((a, b) =>
      supabase
        .from('portal_milk_shifts')
        .select('id, litres, avg_fat, avg_snf, bmcs(cc_code)')
        .eq('dairy_unit_id', dairyUnitId)
        .gte('collection_date', from)
        .lte('collection_date', to)
        .order('id')
        .range(a, b),
    ),
  ]);
  if (history.error) throw new Error(history.error.message);
  if (entries.error) throw new Error(entries.error.message);
  const pct = makePctSource(
    ((history.data ?? []) as DmrHistoryRow[]).map((h) => ({
      period_from: String(h.period_from), period_to: String(h.period_to),
      bmc_code: Number(h.bmc_code), qty: Number(h.qty), fat_lit: Number(h.fat_lit), snf_lit: Number(h.snf_lit),
    })),
    (entries.data ?? []).map((e) => ({
      code: one(e.bmcs)?.cc_code != null ? Number(one(e.bmcs)!.cc_code) : null,
      qty: Number(e.litres ?? 0), fat_pct: Number(e.avg_fat ?? 0), snf_pct: Number(e.avg_snf ?? 0),
    })),
  );
  return buildDmrSheet(days, pct);
}
