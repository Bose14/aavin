import { supabase } from '../supabase';
import { fetchAllPages } from './paging';

/** A portal shift total shaped like the old per-entry rows, so reports built on them keep working. */
export interface PortalMilkRow {
  id: string;
  bmc_id: number | string;
  date: string;
  shift: 'AM' | 'PM';
  quantity_litres: number;
  cans: number;
  rejection_qty: number;
  fat_pct: number;
  snf_pct: number;
  rate_per_litre: number;
  status: 'portal';
  bmcs: { name: string; bmc_code: string } | null;
}

export interface PortalRowFilter {
  dairyUnitId: string | number;
  from?: string;
  to?: string;
  bmcId?: string | number | null;
  shift?: 'AM' | 'PM' | null;
  /** Newest day first (records page) or oldest first (analytics). */
  newestFirst?: boolean;
}

export async function loadPortalMilkRows(f: PortalRowFilter): Promise<{ data: PortalMilkRow[]; error: string | null }> {
  const run = () => {
    let q = supabase
      .from('portal_milk_shifts')
      .select('id, bmc_id, bmc_code, bmc_name, collection_date, shift, cans, litres, avg_fat, avg_snf, bmcs(name, bmc_code)')
      .eq('dairy_unit_id', f.dairyUnitId)
      .not('bmc_id', 'is', null)
      .order('collection_date', { ascending: !f.newestFirst })
      .order('shift', { ascending: f.newestFirst ? false : true })
      .order('id', { ascending: true });
    if (f.from) q = q.gte('collection_date', f.from);
    if (f.to) q = q.lte('collection_date', f.to);
    if (f.bmcId) q = q.eq('bmc_id', f.bmcId);
    if (f.shift) q = q.eq('shift', f.shift === 'AM' ? 'M' : 'E');
    return q;
  };
  const res = await fetchAllPages<Record<string, unknown>>((a, b) => run().range(a, b) as never);
  if (res.error) return { data: [], error: res.error.message };
  const data = (res.data ?? []).map((r) => {
    const b = r.bmcs as { name?: string; bmc_code?: string } | null;
    return {
      id: `p${r.id}`,
      bmc_id: r.bmc_id as number,
      date: String(r.collection_date),
      shift: r.shift === 'M' ? 'AM' : 'PM',
      quantity_litres: Number(r.litres),
      cans: Number(r.cans),
      rejection_qty: 0,
      fat_pct: Number(r.avg_fat),
      snf_pct: Number(r.avg_snf),
      rate_per_litre: 0,
      status: 'portal',
      bmcs: b ? { name: String(b.name ?? r.bmc_name), bmc_code: String(b.bmc_code ?? r.bmc_code) } : { name: String(r.bmc_name), bmc_code: String(r.bmc_code) },
    } as PortalMilkRow;
  });
  return { data, error: null };
}
