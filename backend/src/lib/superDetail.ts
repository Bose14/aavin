/** What the super admin reads about one dairy (diagnostics) and across dairies (comparison). */
import { supabase } from '../supabase';
import { fetchAllPages } from './paging';
import { r2 } from './common';
import { listAgents } from './agentKeys';
import { unitTeamStatus } from './teamStatus';
import { loadAckDays } from './milkAckData';
import { buildProfitLoss } from './bmcProfitLoss';
import { unitRows } from './unitRows';
import type { Row } from './json';

export async function diagnostics(unit: string) {
  const [runs, agents, teams, own] = await Promise.all([
    supabase.from('portal_sync_runs').select('id, status, range_from, range_to, fetched, inserted, updated, error, started_at, finished_at')
      .eq('dairy_unit_id', unit).order('id', { ascending: false }).limit(10),
    listAgents(unit),
    supabase.from('teams').select('code, name, active').order('id'),
    unitTeamStatus(unit),
  ]);
  if (runs.error) throw new Error(runs.error.message);
  if (teams.error) throw new Error(teams.error.message);
  return {
    runs: runs.data ?? [],
    agents: agents.filter((a) => !(a as Row).revoked_at),
    teams: ((teams.data ?? []) as Array<{ code: string; name: string; active: boolean }>)
      .map((t) => ({ code: t.code, name: t.name, active: t.code === 'ADMIN' || (own.get(t.code) ?? t.active !== false) })),
  };
}

async function shiftRows(from: string, to: string): Promise<Row[]> {
  const { data, error } = await fetchAllPages<Row>((a, b) =>
    supabase.from('portal_milk_shifts').select('dairy_unit_id, collection_date, litres').gte('collection_date', from).lte('collection_date', to).order('id').range(a, b) as never);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** First day of the month `back` months before the month of `date`. */
export function monthStart(date: string, back: number): string {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - back, 1)).toISOString().slice(0, 10);
}

/** Litres per month per dairy, oldest month first. */
export function monthlyLitres(rows: Row[], ids: string[], months: string[]) {
  return months.map((month) => ({
    month,
    litres: Object.fromEntries(ids.map((id) => [id, r2(rows.filter((r) => String(r.dairy_unit_id) === id && String(r.collection_date).startsWith(month)).reduce((t, r) => t + (Number(r.litres) || 0), 0))])),
  }));
}

/** Every dairy side by side for the period, and six months of milk up to its end. */
export async function compareDairies(from: string, to: string) {
  const [{ rows: units }, bmcs] = await Promise.all([
    unitRows('id, name'),
    supabase.from('bmcs').select('dairy_unit_id, capacity_litres, is_active'),
  ]);
  if (bmcs.error) throw new Error(bmcs.error.message);
  const months = [5, 4, 3, 2, 1, 0].map((back) => monthStart(to, back).slice(0, 7));
  const trendRows = await shiftRows(monthStart(to, 5), to);
  const period = from >= monthStart(to, 5) ? trendRows.filter((r) => String(r.collection_date) >= from) : await shiftRows(from, to);
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

  const dairies = [];
  // one dairy at a time: each acknowledgement read is already several queries
  for (const u of units) {
    const id = String(u.id);
    const litres = period.filter((r) => String(r.dairy_unit_id) === id).reduce((t, r) => t + (Number(r.litres) || 0), 0);
    const capacity = ((bmcs.data ?? []) as Row[]).filter((b) => String(b.dairy_unit_id) === id && b.is_active !== false).reduce((t, b) => t + (Number(b.capacity_litres) || 0), 0);
    const { rows, total } = buildProfitLoss(await loadAckDays(id, from, to, 'dispatch', { direct: true }));
    const pct = (diff: number, base: number) => (base > 0 ? r2((diff / base) * 100) : null);
    dairies.push({
      id, name: String(u.name), litres: r2(litres), utilisation: capacity > 0 ? r2((litres / (capacity * days)) * 100) : 0,
      inv_qty: total.inv_qty, diff_qty: total.diff_qty, diff_fat_kg: total.diff_fat_kg, diff_snf_kg: total.diff_snf_kg,
      qty_pct: pct(total.diff_qty, total.inv_qty), fat_pct: pct(total.diff_fat_kg, total.inv_fat_kg), snf_pct: pct(total.diff_snf_kg, total.inv_snf_kg),
      loss_bmcs: rows.filter((r) => r.result === 'LOSS').length,
    });
  }
  return { dairies, trend: monthlyLitres(trendRows, dairies.map((d) => d.id), months) };
}
