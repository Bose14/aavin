import { supabase } from '../supabase';
import { fetchAllPages } from './paging';
import { getChartFor, lookupRate } from './rateChart';
import type { MilkType, RateChart } from './rateChart';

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
  /** False when no rate chart covers the date or the fat/SNF falls outside it. */
  rate_found: boolean;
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
  const raw = res.data ?? [];

  // Rate = rate chart lookup on the shift's fat / SNF, by the BMC's milk type and the date's chart.
  const ids = [...new Set(raw.map((r) => String(r.bmc_id)))];
  const typeById = new Map<string, MilkType>();
  if (ids.length > 0) {
    const t = await supabase.from('bmcs').select('id, milk_type').in('id', ids);
    if (t.error) return { data: [], error: t.error.message };
    for (const b of t.data ?? []) typeById.set(String(b.id), b.milk_type === 'BUFFALO' ? 'BUFFALO' : 'COW');
  }
  const charts = new Map<string, RateChart | null>();
  const chartFor = async (type: MilkType, date: string) => {
    const key = `${type}:${date}`;
    if (!charts.has(key)) charts.set(key, await getChartFor(String(f.dairyUnitId), type, date));
    return charts.get(key) ?? null;
  };

  const data: PortalMilkRow[] = [];
  for (const r of raw) {
    const b = r.bmcs as { name?: string; bmc_code?: string } | null;
    const date = String(r.collection_date);
    const fat = Number(r.avg_fat);
    const snf = Number(r.avg_snf);
    let rate: number | null = null;
    try {
      const chart = await chartFor(typeById.get(String(r.bmc_id)) ?? 'COW', date);
      rate = chart ? lookupRate(chart, fat, snf) : null;
    } catch { rate = null; }
    data.push({
      id: `p${r.id}`,
      bmc_id: r.bmc_id as number,
      date,
      shift: r.shift === 'M' ? 'AM' : 'PM',
      quantity_litres: Number(r.litres),
      cans: Number(r.cans),
      rejection_qty: 0,
      fat_pct: fat,
      snf_pct: snf,
      rate_per_litre: rate ?? 0,
      rate_found: rate != null,
      status: 'portal',
      bmcs: { name: String(b?.name ?? r.bmc_name), bmc_code: String(b?.bmc_code ?? r.bmc_code) },
    });
  }
  return { data, error: null };
}
