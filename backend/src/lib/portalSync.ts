import { supabase } from '../supabase';
import { fetchAllPages } from './paging';
import {
  eachDay, extractToken, normalisePortalRows, planUpsert, rowHash, rowKey, toPortalDate, tokenExpiry, type PortalRow,
} from './portalSyncCore';

const cfg = () => ({
  base: (process.env.PORTAL_API_BASE || 'https://aavin-dairy-api.vercel.app').replace(/\/$/, ''),
  email: process.env.PORTAL_EMAIL || '',
  password: process.env.PORTAL_PASSWORD || '',
  union: process.env.PORTAL_UNION_CODE || 'NKL',
  units: (process.env.PORTAL_UNIT_IDS || '6').split(',').map((s) => s.trim()).filter(Boolean),
});

export const portalConfigured = () => { const c = cfg(); return !!c.email && !!c.password; };
export const portalAllowedFor = (dairyUnitId: string) => cfg().units.includes(String(dairyUnitId));

let cached: { token: string; exp: number } | null = null;

async function login(): Promise<string> {
  const c = cfg();
  const res = await fetch(`${c.base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ email: c.email, password: c.password }), signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new Error(`The portal login was refused (${res.status}).`);
  const token = extractToken(await res.json().catch(() => null));
  if (!token) throw new Error('The portal login did not return a token.');
  cached = { token, exp: tokenExpiry(token) ?? Math.floor(Date.now() / 1000) + 600 };
  return token;
}

async function getToken(force = false): Promise<string> {
  if (!force && cached && cached.exp - 60 > Math.floor(Date.now() / 1000)) return cached.token;
  return login();
}

async function fetchDay(iso: string): Promise<unknown> {
  const c = cfg();
  const call = async (token: string) => fetch(`${c.base}/api/milkdata/get`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ recordtype: 'bmcsummary', unioncode: c.union, bmccode: null, startdate: toPortalDate(iso), enddate: toPortalDate(iso) }),
    signal: AbortSignal.timeout(30_000),
  });
  let res = await call(await getToken());
  if (res.status === 401) res = await call(await getToken(true)); // token expired: sign in again, once
  if (!res.ok) throw new Error(`The portal could not return milk data for ${iso} (${res.status}).`);
  return res.json();
}

export interface SyncResult { run_id: number; fetched: number; inserted: number; updated: number; unchanged: number; skipped: number; unmatched: Array<{ code: string; name: string }> }

export async function runMilkSync(dairyUnitId: string, userId: string, from: string, to: string): Promise<SyncResult> {
  // One sync at a time per dairy unit (a double click, or two people).
  const { data: busy, error: busyErr } = await supabase.from('portal_sync_runs').select('id')
    .eq('dairy_unit_id', dairyUnitId).eq('status', 'running').gte('started_at', new Date(Date.now() - 10 * 60_000).toISOString()).limit(1);
  if (busyErr) throw new Error(busyErr.message);
  if (busy?.length) throw new Error('A sync is already running. Please wait for it to finish.');

  const { data: run, error: runErr } = await supabase.from('portal_sync_runs')
    .insert({ dairy_unit_id: dairyUnitId, started_by: Number(userId), range_from: from, range_to: to }).select('id').single();
  if (runErr) throw new Error(runErr.message);
  const runId = run.id as number;

  try {
    // The portal is asked one day at a time, so a day's figures are never a sum over several days.
    const incoming: PortalRow[] = [];
    let skipped = 0;
    const days = eachDay(from, to);
    for (let i = 0; i < days.length; i += 4) {
      const parts = await Promise.all(days.slice(i, i + 4).map(fetchDay));
      for (const p of parts) { const n = normalisePortalRows(p); incoming.push(...n.rows); skipped += n.skipped; }
    }

    const existing = new Map<string, { id: number; row_hash: string }>();
    const stored = new Map<number, Record<string, unknown>>();
    const { data: ex, error: exErr } = await fetchAllPages<Record<string, unknown>>((a, b) =>
      supabase.from('portal_milk_collections')
        .select('id, bmc_code, collection_date, bmc_name, morning_cans, morning_litres, evening_cans, evening_litres, row_hash')
        .eq('dairy_unit_id', dairyUnitId).gte('collection_date', from).lte('collection_date', to).order('id').range(a, b));
    if (exErr) throw new Error(exErr.message);
    for (const r of ex ?? []) {
      existing.set(rowKey({ bmc_code: String(r.bmc_code), collection_date: String(r.collection_date) }), { id: r.id as number, row_hash: String(r.row_hash) });
      stored.set(r.id as number, r);
    }

    const { data: bmcs, error: bErr } = await supabase.from('bmcs').select('id, legacy_bmc_code, code_no').eq('dairy_unit_id', dairyUnitId);
    if (bErr) throw new Error(bErr.message);
    const bmcByCode = new Map<string, number>();
    for (const b of bmcs ?? []) {
      if (b.legacy_bmc_code) bmcByCode.set(String(b.legacy_bmc_code), b.id as number);
      if (b.code_no != null && !bmcByCode.has(String(b.code_no))) bmcByCode.set(String(b.code_no), b.id as number);
    }

    const plan = planUpsert(existing, incoming);
    const body = (r: PortalRow) => ({
      bmc_code: r.bmc_code, bmc_id: bmcByCode.get(r.bmc_code) ?? null, bmc_name: r.bmc_name, collection_date: r.collection_date,
      morning_cans: r.morning_cans, morning_litres: r.morning_litres, evening_cans: r.evening_cans, evening_litres: r.evening_litres,
      row_hash: rowHash(r),
    });

    for (let i = 0; i < plan.inserts.length; i += 200) {
      const { error } = await supabase.from('portal_milk_collections')
        .upsert(plan.inserts.slice(i, i + 200).map((r) => ({ dairy_unit_id: dairyUnitId, ...body(r) })), { onConflict: 'dairy_unit_id,bmc_code,collection_date', ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    }
    for (const u of plan.updates) {
      const old = stored.get(u.id) ?? {};
      const { error: hErr } = await supabase.from('portal_milk_history').insert({
        collection_id: u.id, run_id: runId,
        old_values: { morning_cans: old.morning_cans, morning_litres: old.morning_litres, evening_cans: old.evening_cans, evening_litres: old.evening_litres, bmc_name: old.bmc_name },
        new_values: { morning_cans: u.row.morning_cans, morning_litres: u.row.morning_litres, evening_cans: u.row.evening_cans, evening_litres: u.row.evening_litres, bmc_name: u.row.bmc_name },
      });
      if (hErr) throw new Error(hErr.message);
      const { error } = await supabase.from('portal_milk_collections')
        .update({ ...body(u.row), last_changed_at: new Date().toISOString(), last_seen_at: new Date().toISOString() }).eq('id', u.id);
      if (error) throw new Error(error.message);
    }

    const unmatched = [...new Map(incoming.filter((r) => !bmcByCode.has(r.bmc_code)).map((r) => [r.bmc_code, { code: r.bmc_code, name: r.bmc_name }])).values()];
    const result: SyncResult = {
      run_id: runId, fetched: incoming.length, inserted: plan.inserts.length, updated: plan.updates.length, unchanged: plan.unchanged, skipped, unmatched,
    };
    await supabase.from('portal_sync_runs').update({
      status: 'ok', fetched: result.fetched, inserted: result.inserted, updated: result.updated, unchanged: result.unchanged,
      unmatched, finished_at: new Date().toISOString(),
    }).eq('id', runId);
    return result;
  } catch (err) {
    await supabase.from('portal_sync_runs').update({ status: 'failed', error: (err as Error).message.slice(0, 500), finished_at: new Date().toISOString() }).eq('id', runId);
    throw err;
  }
}

export async function listRuns(dairyUnitId: string) {
  const { data, error } = await supabase.from('portal_sync_runs')
    .select('id, range_from, range_to, status, fetched, inserted, updated, unchanged, unmatched, error, started_by, started_at, finished_at')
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

export interface AbstractRow {
  bmc_id: number | null; bmc_code: string; bmc_name: string;
  morning_cans: number; morning_litres: number; evening_cans: number; evening_litres: number; all_cans: number; all_litres: number;
}

/** The BMC Abstract Report: milk collected per BMC on one day, as synced from the portal (cans and litres only). */
export async function loadAbstract(dairyUnitId: string, date: string, bmcId: string | null): Promise<{ union: string; rows: AbstractRow[] }> {
  let q = supabase.from('portal_milk_collections')
    .select('bmc_id, bmc_code, bmc_name, morning_cans, morning_litres, evening_cans, evening_litres')
    .eq('dairy_unit_id', dairyUnitId).eq('collection_date', date);
  if (bmcId) q = q.eq('bmc_id', Number(bmcId));
  const [{ data, error }, unit] = await Promise.all([
    q.order('bmc_name'),
    supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  const rows = (data ?? []).map((r) => {
    const mc = Number(r.morning_cans ?? 0); const ml = Number(r.morning_litres ?? 0);
    const ec = Number(r.evening_cans ?? 0); const el = Number(r.evening_litres ?? 0);
    return {
      bmc_id: (r.bmc_id as number | null) ?? null, bmc_code: String(r.bmc_code), bmc_name: String(r.bmc_name),
      morning_cans: mc, morning_litres: ml, evening_cans: ec, evening_litres: el, all_cans: mc + ec, all_litres: Math.round((ml + el) * 100) / 100,
    };
  });
  return { union: String(unit.data?.name ?? ''), rows };
}
