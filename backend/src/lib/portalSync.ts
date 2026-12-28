import { supabase } from '../supabase';
import { fetchAllPages } from './paging';
import {
  detailHash, detailKey, eachDay, extractToken, normaliseDetailRows, planDetailUpsert, summariseDays, summariseShifts, toPortalDate, tokenExpiry, weightedPct,
  type DetailRow,
} from './portalSyncCore';
import { r2, r3 } from './common';

const cfg = () => ({
  base: (process.env.PORTAL_API_BASE || 'https://aavin-dairy-api.vercel.app').replace(/\/$/, ''),
  email: process.env.PORTAL_EMAIL || '',
  password: process.env.PORTAL_PASSWORD || '',
  union: process.env.PORTAL_UNION_CODE || 'NKL',
  units: (process.env.PORTAL_UNIT_IDS || '6').split(',').map((s) => s.trim()).filter(Boolean),
});

export const portalConfigured = () => { const c = cfg(); return !!c.email && !!c.password; };

/** The dairies that sync, with their portal union code: those named on the server, plus any given a code by the super admin. */
export async function portalUnits(): Promise<Map<string, string>> {
  const c = cfg();
  const out = new Map(c.units.map((id) => [id, c.union]));
  const { data, error } = await supabase.from('dairy_units').select('id, portal_union_code');
  if (error && error.code !== '42703') throw new Error(error.message);
  for (const u of (data ?? []) as Array<{ id: number; portal_union_code?: string | null }>) if (u.portal_union_code) out.set(String(u.id), u.portal_union_code);
  return out;
}
export const portalAllowedFor = async (dairyUnitId: string) => (await portalUnits()).has(String(dairyUnitId));

/** A portal or sync-state problem the admin can act on: its message is shown as is (database errors are not). */
export class PortalError extends Error {
  constructor(message: string, public status = 502) { super(message); }
}

let cached: { token: string; exp: number } | null = null;

async function login(): Promise<string> {
  const c = cfg();
  const res = await fetch(`${c.base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ email: c.email, password: c.password }), signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new PortalError(`The portal login was refused (${res.status}).`);
  const token = extractToken(await res.json().catch(() => null));
  if (!token) throw new PortalError('The portal login did not return a token.');
  cached = { token, exp: tokenExpiry(token) ?? Math.floor(Date.now() / 1000) + 600 };
  return token;
}

async function getToken(force = false): Promise<string> {
  if (!force && cached && cached.exp - 60 > Math.floor(Date.now() / 1000)) return cached.token;
  return login();
}

async function fetchDay(iso: string, union: string): Promise<unknown> {
  const c = cfg();
  const call = async (token: string) => fetch(`${c.base}/api/milkdata/get`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ recordtype: 'bmc', unioncode: union, bmccode: null, startdate: toPortalDate(iso), enddate: toPortalDate(iso) }),
    signal: AbortSignal.timeout(30_000),
  });
  let res = await call(await getToken());
  if (res.status === 401) res = await call(await getToken(true)); // token expired: sign in again, once
  if (!res.ok) throw new PortalError(`The portal could not return milk data for ${iso} (${res.status}).`);
  return res.json();
}

export interface SyncResult {
  run_id: number; fetched: number; inserted: number; updated: number; unchanged: number; removed: number; skipped: number;
  unmatched: Array<{ code: string; name: string }>;
}

/** The first day the dairy unit has portal milk for, or null. */
export async function firstMilkDay(dairyUnitId: string): Promise<string | null> {
  const { data, error } = await supabase.from('portal_milk_shifts').select('collection_date')
    .eq('dairy_unit_id', dairyUnitId).order('collection_date', { ascending: true }).limit(1);
  if (error) throw new Error(error.message);
  return data?.[0]?.collection_date ? String(data[0].collection_date) : null;
}

export async function runMilkSync(dairyUnitId: string, userId: string | null, from: string, to: string): Promise<SyncResult> {
  const union = (await portalUnits()).get(String(dairyUnitId));
  if (!union) throw new PortalError('Portal sync is not set up for this dairy unit.', 403);
  // One sync at a time per dairy unit (a double click, or two people).
  const { data: busy, error: busyErr } = await supabase.from('portal_sync_runs').select('id')
    .eq('dairy_unit_id', dairyUnitId).eq('status', 'running').gte('started_at', new Date(Date.now() - 10 * 60_000).toISOString()).limit(1);
  if (busyErr) throw new Error(busyErr.message);
  if (busy?.length) throw new PortalError('A sync is already running. Please wait for it to finish.', 409);

  const { data: run, error: runErr } = await supabase.from('portal_sync_runs')
    .insert({ dairy_unit_id: dairyUnitId, started_by: userId ? Number(userId) : null, range_from: from, range_to: to }).select('id').single();
  if (runErr) throw new Error(runErr.message);
  const runId = run.id as number;

  try {
    // The portal is asked one day at a time.
    const incoming: DetailRow[] = [];
    let skipped = 0;
    const days = eachDay(from, to);
    for (let i = 0; i < days.length; i += 3) {
      const parts = await Promise.all(days.slice(i, i + 3).map((day) => fetchDay(day, union)));
      for (const p of parts) { const n = normaliseDetailRows(p); incoming.push(...n.rows); skipped += n.skipped; }
    }

    const existing = new Map<string, { id: number; row_hash: string; collection_date: string }>();
    const stored = new Map<number, Record<string, unknown>>();
    const { data: ex, error: exErr } = await fetchAllPages<Record<string, unknown>>((a, b) =>
      supabase.from('portal_milk_details')
        .select('id, bmc_code, collection_date, shift, society_code, bmc_name, society_name, cans, litres, fat, snf, kg_fat, kg_snf, row_hash')
        .eq('dairy_unit_id', dairyUnitId).gte('collection_date', from).lte('collection_date', to).order('id').range(a, b));
    if (exErr) throw new Error(exErr.message);
    for (const r of ex ?? []) {
      const row = { bmc_code: String(r.bmc_code), collection_date: String(r.collection_date), shift: String(r.shift), society_code: String(r.society_code) };
      existing.set(detailKey(row), { id: r.id as number, row_hash: String(r.row_hash), collection_date: row.collection_date });
      stored.set(r.id as number, r);
    }

    const { data: bmcs, error: bErr } = await supabase.from('bmcs').select('id, legacy_bmc_code, code_no').eq('dairy_unit_id', dairyUnitId);
    if (bErr) throw new Error(bErr.message);
    const bmcByCode = new Map<string, number>();
    for (const b of bmcs ?? []) {
      if (b.legacy_bmc_code) bmcByCode.set(String(b.legacy_bmc_code), b.id as number);
      if (b.code_no != null && !bmcByCode.has(String(b.code_no))) bmcByCode.set(String(b.code_no), b.id as number);
    }

    const plan = planDetailUpsert(existing, incoming);
    const body = (r: DetailRow) => ({
      bmc_code: r.bmc_code, bmc_id: bmcByCode.get(r.bmc_code) ?? null, bmc_name: r.bmc_name, collection_date: r.collection_date, shift: r.shift,
      society_code: r.society_code, society_name: r.society_name, cans: r.cans, litres: r.litres, fat: r.fat, snf: r.snf,
      kg_fat: r.kg_fat, kg_snf: r.kg_snf, row_hash: detailHash(r),
    });
    const vals = (r: Record<string, unknown> | DetailRow) => ({
      bmc_name: r.bmc_name, society_name: r.society_name, cans: r.cans, litres: Number(r.litres), fat: Number(r.fat), snf: Number(r.snf), kg_fat: Number(r.kg_fat), kg_snf: Number(r.kg_snf),
    });

    for (let i = 0; i < plan.inserts.length; i += 300) {
      const { error } = await supabase.from('portal_milk_details')
        .upsert(plan.inserts.slice(i, i + 300).map((r) => ({ dairy_unit_id: dairyUnitId, ...body(r) })), { onConflict: 'dairy_unit_id,bmc_code,collection_date,shift,society_code', ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    }
    const history: Array<Record<string, unknown>> = [];
    for (const u of plan.updates) {
      history.push({ dairy_unit_id: dairyUnitId, run_id: runId, action: 'edit', detail_key: detailKey(u.row), old_values: vals(stored.get(u.id) ?? {}), new_values: vals(u.row) });
      const { error } = await supabase.from('portal_milk_details').update({ ...body(u.row), last_changed_at: new Date().toISOString() }).eq('id', u.id);
      if (error) throw new Error(error.message);
    }
    for (const rm of plan.removed) {
      history.push({ dairy_unit_id: dairyUnitId, run_id: runId, action: 'remove', detail_key: rm.key, old_values: vals(stored.get(rm.id) ?? {}), new_values: null });
    }
    for (let i = 0; i < plan.removed.length; i += 200) {
      const { error } = await supabase.from('portal_milk_details').delete().in('id', plan.removed.slice(i, i + 200).map((x) => x.id));
      if (error) throw new Error(error.message);
    }
    for (let i = 0; i < history.length; i += 300) {
      const { error } = await supabase.from('portal_milk_detail_history').insert(history.slice(i, i + 300));
      if (error) throw new Error(error.message);
    }

    // The per-BMC shift totals are recalculated only for the days where a line changed, so a long re-read rewrites little.
    if (plan.inserts.length || plan.updates.length || plan.removed.length) {
      const touched = [...new Set([
        ...plan.inserts.map((r) => r.collection_date), ...plan.updates.map((u) => u.row.collection_date), ...plan.removed.map((x) => x.key.split('|')[1]),
      ])];
      const { data: all, error: allErr } = await fetchAllPages<Record<string, unknown>>((a, b) =>
        supabase.from('portal_milk_details')
          .select('bmc_code, bmc_name, collection_date, shift, society_code, society_name, cans, litres, fat, snf, kg_fat, kg_snf')
          .eq('dairy_unit_id', dairyUnitId).in('collection_date', touched).order('id').range(a, b));
      if (allErr) throw new Error(allErr.message);
      const summaries = summariseShifts((all ?? []).map((r) => ({
        bmc_code: String(r.bmc_code), bmc_name: String(r.bmc_name), collection_date: String(r.collection_date), shift: r.shift as 'M' | 'E',
        society_code: String(r.society_code), society_name: String(r.society_name), cans: Number(r.cans), litres: Number(r.litres),
        fat: Number(r.fat), snf: Number(r.snf), kg_fat: Number(r.kg_fat), kg_snf: Number(r.kg_snf),
      })));
      const { error: delErr } = await supabase.from('portal_milk_shifts').delete().eq('dairy_unit_id', dairyUnitId).in('collection_date', touched);
      if (delErr) throw new Error(delErr.message);
      for (let i = 0; i < summaries.length; i += 300) {
        const { error } = await supabase.from('portal_milk_shifts').insert(summaries.slice(i, i + 300).map((s) => ({
          dairy_unit_id: dairyUnitId, bmc_id: bmcByCode.get(s.bmc_code) ?? null, ...s,
        })));
        if (error) throw new Error(error.message);
      }
    }

    const unmatched = [...new Map(incoming.filter((r) => !bmcByCode.has(r.bmc_code)).map((r) => [r.bmc_code, { code: r.bmc_code, name: r.bmc_name }])).values()];
    const result: SyncResult = {
      run_id: runId, fetched: incoming.length, inserted: plan.inserts.length, updated: plan.updates.length, unchanged: plan.unchanged,
      removed: plan.removed.length, skipped, unmatched,
    };
    await supabase.from('portal_sync_runs').update({
      status: 'ok', fetched: result.fetched, inserted: result.inserted, updated: result.updated, unchanged: result.unchanged, removed: result.removed,
      unmatched, finished_at: new Date().toISOString(),
    }).eq('id', runId);
    return result;
  } catch (err) {
    await supabase.from('portal_sync_runs').update({ status: 'failed', error: (err as Error).message.slice(0, 500), finished_at: new Date().toISOString() }).eq('id', runId);
    throw err;
  }
}

export interface ShiftFigures { cans: number; litres: number; kg_fat: number; kg_snf: number; avg_fat: number; avg_snf: number }
/** The BMC code used inside the app (for example 80), by BMC id. The portal's own code (for example 42455) stays the sync key. */
async function appCodes(dairyUnitId: string, ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!ids.length) return out;
  const { data, error } = await supabase.from('bmcs').select('id, bmc_code').eq('dairy_unit_id', dairyUnitId).in('id', ids);
  if (error) throw new Error(error.message);
  for (const b of data ?? []) out.set(b.id as number, String(b.bmc_code ?? ''));
  return out;
}

export interface AbstractRow {
  bmc_id: number | null; bmc_code: string; code: string; bmc_name: string; morning: ShiftFigures; evening: ShiftFigures; all: ShiftFigures;
}
const zero = (): ShiftFigures => ({ cans: 0, litres: 0, kg_fat: 0, kg_snf: 0, avg_fat: 0, avg_snf: 0 });

/** Adds shift figures together; the average fat / SNF is recalculated from the kilograms (litre-weighted). */
export function combine(a: ShiftFigures, b: ShiftFigures): ShiftFigures {
  const litres = r2(a.litres + b.litres); const kg_fat = r3(a.kg_fat + b.kg_fat); const kg_snf = r3(a.kg_snf + b.kg_snf);
  return { cans: a.cans + b.cans, litres, kg_fat, kg_snf, avg_fat: weightedPct(kg_fat, litres), avg_snf: weightedPct(kg_snf, litres) };
}

/** The BMC Abstract Report: milk collected per BMC on one day, morning / evening / all. */
export async function loadAbstract(dairyUnitId: string, date: string, bmcId: string | null): Promise<{ union: string; rows: AbstractRow[] }> {
  let q = supabase.from('portal_milk_shifts')
    .select('bmc_id, bmc_code, bmc_name, shift, cans, litres, kg_fat, kg_snf, avg_fat, avg_snf')
    .eq('dairy_unit_id', dairyUnitId).eq('collection_date', date);
  if (bmcId) q = q.eq('bmc_id', Number(bmcId));
  const [{ data, error }, unit] = await Promise.all([q, supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle()]);
  if (error) throw new Error(error.message);
  const byBmc = new Map<string, AbstractRow>();
  for (const r of data ?? []) {
    const row = byBmc.get(String(r.bmc_code)) ?? { bmc_id: (r.bmc_id as number | null) ?? null, bmc_code: String(r.bmc_code), code: '', bmc_name: String(r.bmc_name), morning: zero(), evening: zero(), all: zero() };
    const f: ShiftFigures = { cans: Number(r.cans), litres: Number(r.litres), kg_fat: Number(r.kg_fat), kg_snf: Number(r.kg_snf), avg_fat: Number(r.avg_fat), avg_snf: Number(r.avg_snf) };
    if (r.shift === 'M') row.morning = f; else row.evening = f;
    byBmc.set(row.bmc_code, row);
  }
  const codes = await appCodes(dairyUnitId, [...byBmc.values()].map((r) => r.bmc_id).filter((x): x is number => x != null));
  const rows = [...byBmc.values()].map((r) => ({ ...r, code: (r.bmc_id != null ? codes.get(r.bmc_id) : '') || r.bmc_code, all: combine(r.morning, r.evening) }))
    .sort((a, b) => a.bmc_name.localeCompare(b.bmc_name));
  return { union: String(unit.data?.name ?? ''), rows };
}

export interface DetailOut {
  id: number; bmc_id: number | null; bmc_code: string; code: string; bmc_name: string; shift: 'M' | 'E'; society_code: string; society_name: string;
  cans: number; litres: number; fat: number; snf: number; kg_fat: number; kg_snf: number;
}

/** The BMC Detail Report: every collection society's milk for one day (optionally one BMC or one shift). */
export async function loadDetail(dairyUnitId: string, date: string, bmcId: string | null, shift: string | null): Promise<{ union: string; rows: DetailOut[] }> {
  let q = supabase.from('portal_milk_details')
    .select('id, bmc_id, bmc_code, bmc_name, shift, society_code, society_name, cans, litres, fat, snf, kg_fat, kg_snf')
    .eq('dairy_unit_id', dairyUnitId).eq('collection_date', date);
  if (bmcId) q = q.eq('bmc_id', Number(bmcId));
  if (shift === 'M' || shift === 'E') q = q.eq('shift', shift);
  const [{ data, error }, unit] = await Promise.all([
    q.order('bmc_name').order('shift', { ascending: false }).order('society_name'),
    supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  const codes = await appCodes(dairyUnitId, [...new Set((data ?? []).map((r) => r.bmc_id).filter((x): x is number => typeof x === 'number'))]);
  const rows = (data ?? []).map((r) => ({
    id: r.id as number, bmc_id: (r.bmc_id as number | null) ?? null, bmc_code: String(r.bmc_code),
    code: (r.bmc_id != null ? codes.get(r.bmc_id as number) : '') || String(r.bmc_code), bmc_name: String(r.bmc_name), shift: r.shift as 'M' | 'E',
    society_code: String(r.society_code), society_name: String(r.society_name), cans: Number(r.cans), litres: Number(r.litres),
    fat: Number(r.fat), snf: Number(r.snf), kg_fat: Number(r.kg_fat), kg_snf: Number(r.kg_snf),
  }));
  return { union: String(unit.data?.name ?? ''), rows };
}

export async function listRuns(dairyUnitId: string) {
  const { data, error } = await supabase.from('portal_sync_runs')
    .select('id, range_from, range_to, status, fetched, inserted, updated, unchanged, removed, unmatched, error, started_by, started_at, finished_at')
    .eq('dairy_unit_id', dairyUnitId).order('id', { ascending: false }).limit(20);
  if (error) throw new Error(error.message);
  const ids = [...new Set((data ?? []).map((r) => r.started_by).filter((x): x is number => typeof x === 'number'))];
  const names = new Map<number, string>();
  if (ids.length) {
    const { data: us } = await supabase.from('users').select('id, full_name').in('id', ids);
    for (const u of us ?? []) names.set(u.id as number, (u.full_name as string) ?? '');
  }
  return (data ?? []).map((r) => ({ ...r, started_by_name: r.started_by ? names.get(r.started_by as number) ?? null : null }));
}

/** BMC Analytics: day-by-day totals for a date range (all BMCs, or one), from the synced portal data. */
export async function loadAnalytics(dairyUnitId: string, from: string, to: string, bmcId: string | null) {
  const run = () => {
    let q = supabase.from('portal_milk_shifts')
      .select('collection_date, shift, cans, litres, kg_fat, kg_snf')
      .eq('dairy_unit_id', dairyUnitId).gte('collection_date', from).lte('collection_date', to)
      .order('collection_date').order('id');
    if (bmcId) q = q.eq('bmc_id', Number(bmcId));
    return q;
  };
  const res = await fetchAllPages<Record<string, unknown>>((a, b) => run().range(a, b) as never);
  if (res.error) throw new Error(res.error.message);
  return summariseDays((res.data ?? []).map((r) => ({
    date: String(r.collection_date), shift: String(r.shift), cans: Number(r.cans), litres: Number(r.litres), kg_fat: Number(r.kg_fat), kg_snf: Number(r.kg_snf),
  })));
}
