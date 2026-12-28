import { supabase } from '../supabase';
import { fetchAllPages } from './paging';
import { r2 } from './common';
import { superAdminAuthIds } from './platformAdmins';
import { supabase as db } from '../supabase';
import { unitRows } from './unitRows';
import { UNIT_FEATURE_KEYS, isPaused, normalizeUnitFeatures } from './unitFeatures';
import { healthAlerts, readiness, type Alert, type HealthInput, type Readiness } from './superHealth';
import { addDays, todayIst } from './common';
import { portalUnits } from './portalSync';
import { ONLINE_MS } from './agentKeys';
import type { Row } from './json';

/** One dairy's line on the super admin page: what it holds, what it did in the period, and who is using it. */
export interface DairyOverview {
  id: string;
  name: string;
  short_code: string | null;
  report_title: string | null;
  report_address: string | null;
  bmcs: number;
  users: number;
  admins: number;
  signed_in_7d: number;
  last_sign_in: string | null;
  milk_litres: number;
  utilisation: number;
  tanker_trips: number;
  vehicle_trips: number;
  stock_entries: number;
  last_entry: string | null;
  agents: number;
  sync_status: string | null;
  sync_at: string | null;
  paused: boolean;
  paused_reason: string | null;
  modules_on: number;
  modules_total: number;
  agents_offline: number;
  alerts: Alert[];
  readiness: Readiness;
}

/** Figures that do not depend on the chosen period. */
export interface Latest { last_milk: string | null; last_activity: string | null; unchecked_loads: number }

export interface OverviewInput {
  units: Row[];
  bmcs: Row[];
  users: Row[];
  signIns: Map<string, string>;
  superAdmins?: Set<string>;
  shifts: Row[];
  trips: Row[];
  vehicles: Row[];
  stock: Row[];
  agents?: Row[];
  syncs?: Row[];
  latest?: Map<string, Latest>;
  portal?: Map<string, string>;
  from: string;
  to: string;
  now: number;
}

const later = (a: string | null, b: string | null) => (a && (!b || a > b) ? a : b);

export function buildOverview(d: OverviewInput): DairyOverview[] {
  const days = Math.round((Date.parse(d.to) - Date.parse(d.from)) / 86_400_000) + 1;
  const of = (rows: Row[], id: string) => rows.filter((r) => String(r.dairy_unit_id) === id);
  return d.units.map((u) => {
    const id = String(u.id);
    const bmcs = of(d.bmcs, id).filter((b) => b.is_active !== false);
    // the super admin is not one of a dairy's users
    const users = of(d.users, id).filter((x) => x.is_active !== false && !d.superAdmins?.has(String(x.auth_user_id)));
    const signIns = users.map((x) => d.signIns.get(String(x.auth_user_id))).filter((x): x is string => !!x);
    const litres = of(d.shifts, id).reduce((t, r) => t + (Number(r.litres) || 0), 0);
    const capacity = bmcs.reduce((t, r) => t + (Number(r.capacity_litres) || 0), 0);
    const trips = of(d.trips, id);
    const vehicles = of(d.vehicles, id);
    const stock = of(d.stock, id);
    // rows come in id order: the last one is the newest run
    const sync = of(d.syncs ?? [], id).slice(-1)[0];
    const paused = isPaused(u as never, new Date(d.now));
    const features = normalizeUnitFeatures(u.features);
    const live = of(d.agents ?? [], id).filter((a) => !a.revoked_at);
    const offline = live.filter((a) => !a.last_seen_at || d.now - Date.parse(String(a.last_seen_at)) >= Math.max(ONLINE_MS, 3_600_000)).length;
    const admins = users.filter((x) => (x.teams as { code?: string } | null)?.code === 'ADMIN').length;
    const latest = d.latest?.get(id) ?? { last_milk: null, last_activity: null, unchecked_loads: 0 };
    const health: HealthInput = {
      paused, paused_reason: (u.paused_reason as string | null) ?? null, admins, bmcs: bmcs.length, signed_in_ever: signIns.length > 0,
      sync_status: (sync?.status as string | undefined) ?? null, agents: live.length, agents_offline: offline, ...latest, today: todayIst(),
      portal_on: features.bmc_portal, portal_code: !!d.portal?.has(id),
    };
    return {
      paused,
      paused_reason: health.paused_reason,
      modules_on: UNIT_FEATURE_KEYS.filter((k) => features[k]).length,
      modules_total: UNIT_FEATURE_KEYS.length,
      agents_offline: offline,
      alerts: healthAlerts(health),
      readiness: readiness(health),
      id,
      name: String(u.name),
      short_code: (u.short_code as string | null) ?? null,
      report_title: (u.report_title as string | null) ?? null,
      report_address: (u.report_address as string | null) ?? null,
      bmcs: bmcs.length,
      users: users.length,
      admins,
      signed_in_7d: signIns.filter((s) => Date.parse(s) >= d.now - 7 * 86_400_000).length,
      last_sign_in: signIns.reduce<string | null>(later, null),
      milk_litres: r2(litres),
      utilisation: capacity > 0 && days > 0 ? r2((litres / (capacity * days)) * 100) : 0,
      tanker_trips: trips.length,
      vehicle_trips: vehicles.length,
      stock_entries: stock.length,
      agents: live.length,
      sync_status: (sync?.status as string | undefined) ?? null,
      sync_at: (sync?.finished_at as string | undefined) ?? (sync?.started_at as string | undefined) ?? null,
      last_entry: [...trips, ...vehicles, ...stock].map((r) => String(r.created_at ?? '')).reduce<string | null>(later, null),
    };
  });
}

/** Reads every row of a table, or of its rows inside a date range, page by page. */
async function all(table: string, columns: string, dateColumn?: string, from?: string, to?: string): Promise<Row[]> {
  const { data, error } = await fetchAllPages<Row>((a, b) => {
    let q = supabase.from(table).select(columns);
    if (dateColumn) q = q.gte(dateColumn, from!).lte(dateColumn, to!);
    return q.order('id').range(a, b) as never;
  });
  if (error) throw new Error(`${table}: ${error.message}`);
  return data ?? [];
}

async function lastSignIns(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`sign-ins: ${error.message}`);
    for (const u of data.users) if (u.last_sign_in_at) out.set(u.id, u.last_sign_in_at);
    if (data.users.length < 1000) break;
  }
  return out;
}

/** The newest value of one column for one dairy, or null. */
async function newest(table: string, column: string, unit: string, select = column): Promise<Row | null> {
  const { data, error } = await db.from(table).select(select).eq('dairy_unit_id', unit).order(column, { ascending: false }).limit(1);
  if (error) throw new Error(`${table}: ${error.message}`);
  return ((data ?? []) as unknown as Row[])[0] ?? null;
}

async function latestOf(unit: string, today: string): Promise<{ sync: Row | null; latest: Latest }> {
  const [sync, milk, trip, vehicle, stock, waiting] = await Promise.all([
    newest('portal_sync_runs', 'id', unit, 'id, dairy_unit_id, status, started_at, finished_at'),
    newest('portal_milk_shifts', 'collection_date', unit),
    newest('tanker_trips', 'created_at', unit),
    newest('mfg_vehicle_trips', 'created_at', unit),
    newest('mfg_stock_ledger', 'created_at', unit),
    db.from('tanker_trips').select('id', { count: 'exact', head: true }).eq('dairy_unit_id', unit).is('qc_status', null)
      .eq('direct_dispatch', false).gte('trip_date', addDays(today, -14)).lt('trip_date', addDays(today, -2)),
  ]);
  if (waiting.error) throw new Error(`tanker_trips: ${waiting.error.message}`);
  const activity = [trip, vehicle, stock].map((r) => String(r?.created_at ?? '')).reduce<string | null>(later, null);
  return { sync, latest: { last_milk: milk ? String(milk.collection_date) : null, last_activity: activity, unchecked_loads: waiting.count ?? 0 } };
}

export async function loadOverview(from: string, to: string): Promise<DairyOverview[]> {
  const [{ rows: units }, bmcs, users, signIns, shifts, trips, vehicles, stock, superAdmins, agents, portal] = await Promise.all([
    unitRows('id, name, short_code, report_title, report_address, is_active, paused_reason, features'),
    all('bmcs', 'id, dairy_unit_id, capacity_litres, is_active'),
    all('users', 'id, dairy_unit_id, auth_user_id, is_active, teams(code)'),
    lastSignIns(),
    all('portal_milk_shifts', 'id, dairy_unit_id, litres', 'collection_date', from, to),
    all('tanker_trips', 'id, dairy_unit_id, created_at', 'trip_date', from, to),
    all('mfg_vehicle_trips', 'id, dairy_unit_id, created_at', 'entry_date', from, to),
    all('mfg_stock_ledger', 'id, dairy_unit_id, created_at', 'entry_date', from, to),
    superAdminAuthIds(),
    all('agent_keys', 'id, dairy_unit_id, revoked_at, last_seen_at'),
    portalUnits(),
  ]);
  const today = todayIst();
  const perUnit = await Promise.all(units.map(async (u) => [String(u.id), await latestOf(String(u.id), today)] as const));
  const syncs = perUnit.map(([, x]) => x.sync).filter((x): x is Row => !!x);
  const latest = new Map(perUnit.map(([id, x]) => [id, x.latest]));
  return buildOverview({ superAdmins, agents, syncs, latest, portal, units, bmcs, users, signIns, shifts, trips, vehicles, stock, from, to, now: Date.now() })
    .sort((a, b) => a.name.localeCompare(b.name));
}
