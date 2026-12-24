/**
 * Pure helpers for the portal milk sync (no network, no database).
 * The portal returns one row per BMC per day with morning and evening cans/litres.
 */
import { createHash } from 'node:crypto';
import { addDays, r2, r3 } from './common';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 2026-12-02 -> 02-Dec-2026 (the portal's date format). */
export function toPortalDate(iso: string): string {
  return `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

export const MAX_SYNC_DAYS = 31;

/**
 * The past days the nightly catch-up reads again, because a BMC can upload to the portal days late. It covers the
 * last MAX_SYNC_DAYS but never a unit's first day of data or anything before it: a unit's balances start there, so
 * milk added earlier would change every opening balance after it. Null when there is nothing to re-read.
 */
export function catchUpRange(today: string, firstDay: string | null): { from: string; to: string } | null {
  if (!firstDay) return null;
  const oldest = addDays(today, -(MAX_SYNC_DAYS - 1));
  const afterFirst = addDays(firstDay, 1);
  const from = oldest > afterFirst ? oldest : afterFirst;
  return from <= today ? { from, to: today } : null;
}

export function validateSyncRange(from: unknown, to: unknown, today: string): string | null {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (typeof from !== 'string' || typeof to !== 'string' || !re.test(from) || !re.test(to)) return 'Choose the dates to sync.';
  if (from > to) return 'The start date must not be after the end date.';
  if (to > today) return 'Future dates cannot be synced.';
  if (eachDay(from, to).length > MAX_SYNC_DAYS) return `Sync at most ${MAX_SYNC_DAYS} days at a time.`;
  return null;
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** One line of the portal's detail response: a BMC's milk from one collection society in one shift. */
export interface DetailRow {
  bmc_code: string; bmc_name: string; collection_date: string; shift: 'M' | 'E';
  society_code: string; society_name: string;
  cans: number; litres: number; fat: number; snf: number; kg_fat: number; kg_snf: number;
}

/** Reads the portal's detail response. Lines without a BMC, society, date or shift are skipped and counted. */
export function normaliseDetailRows(raw: unknown): { rows: DetailRow[]; skipped: number } {
  if (!Array.isArray(raw)) return { rows: [], skipped: 0 };
  const rows: DetailRow[] = [];
  let skipped = 0;
  for (const r of raw as Array<Record<string, unknown>>) {
    const bmc = r?.bmccode == null ? '' : String(r.bmccode).trim();
    const society = r?.code == null ? '' : String(r.code).trim();
    const date = typeof r?.date === 'string' ? r.date.slice(0, 10) : '';
    const shift = String(r?.shift ?? '').trim().toUpperCase().slice(0, 1);
    if (!bmc || !society || !/^\d{4}-\d{2}-\d{2}$/.test(date) || (shift !== 'M' && shift !== 'E')) { skipped += 1; continue; }
    const litres = num(r.litres) ?? 0;
    const fat = num(r.fat) ?? 0;
    const snf = num(r.snf) ?? 0;
    rows.push({
      bmc_code: bmc, bmc_name: String(r.bmcname ?? '').trim() || bmc, collection_date: date, shift,
      society_code: society, society_name: String(r.cluster ?? '').trim() || society,
      cans: Math.round(num(r.cans) ?? 0), litres, fat, snf,
      kg_fat: num(r.ltfat) ?? r3((litres * fat) / 100), kg_snf: num(r.ltsnf) ?? r3((litres * snf) / 100),
    });
  }
  return { rows, skipped };
}

export const detailKey = (r: { bmc_code: string; collection_date: string; shift: string; society_code: string }) =>
  `${r.bmc_code}|${r.collection_date}|${r.shift}|${r.society_code}`;

/** Fingerprint of everything we store, so an unchanged line is recognised without comparing field by field. */
export function detailHash(r: DetailRow): string {
  return createHash('sha1')
    .update(JSON.stringify([r.bmc_name, r.society_name, r.cans, r.litres, r.fat, r.snf, r.kg_fat, r.kg_snf]))
    .digest('hex');
}

/**
 * Splits incoming lines into new, changed and unchanged against what is stored (key -> id and hash).
 * Stored lines of a day the portal returned lines for, but missing from the new response, are `removed`.
 * A BMC with no incoming lines at all for a day removes nothing (an empty or partial response must not wipe its milk).
 */
export function planDetailUpsert(existing: Map<string, { id: number; row_hash: string; collection_date: string }>, incoming: DetailRow[]) {
  const inserts: DetailRow[] = [];
  const updates: Array<{ id: number; row: DetailRow }> = [];
  let unchanged = 0;
  const seen = new Set<string>();
  const bmcDaysWithData = new Set<string>();
  const bmcDayOf = (key: string) => key.split('|', 2).join('|'); // bmc|date
  for (const r of incoming) {
    const k = detailKey(r);
    if (seen.has(k)) continue; // the portal repeated a line within one response
    seen.add(k);
    bmcDaysWithData.add(bmcDayOf(k));
    const have = existing.get(k);
    if (!have) inserts.push(r);
    else if (have.row_hash !== detailHash(r)) updates.push({ id: have.id, row: r });
    else unchanged += 1;
  }
  const removed: Array<{ id: number; key: string }> = [];
  for (const [key, have] of existing) if (!seen.has(key) && bmcDaysWithData.has(bmcDayOf(key))) removed.push({ id: have.id, key });
  return { inserts, updates, unchanged, removed };
}

export interface ShiftSummary {
  bmc_code: string; bmc_name: string; collection_date: string; shift: 'M' | 'E';
  societies: number; cans: number; litres: number; kg_fat: number; kg_snf: number; avg_fat: number; avg_snf: number;
}

/** Fat or SNF percentage of a quantity of milk: kilograms of solids over litres (litre-weighted, not a plain average of percentages). */
export const weightedPct = (kg: number, litres: number) => (litres > 0 ? r2((kg / litres) * 100) : 0);

/** Totals per BMC, day and shift: cans, litres, kg fat, kg SNF and the litre-weighted average fat and SNF. */
export function summariseShifts(rows: DetailRow[]): ShiftSummary[] {
  const map = new Map<string, ShiftSummary>();
  const seen = new Set<string>();
  for (const r of rows) {
    const dk = detailKey(r);
    if (seen.has(dk)) continue;
    seen.add(dk);
    const k = `${r.bmc_code}|${r.collection_date}|${r.shift}`;
    const s = map.get(k) ?? { bmc_code: r.bmc_code, bmc_name: r.bmc_name, collection_date: r.collection_date, shift: r.shift, societies: 0, cans: 0, litres: 0, kg_fat: 0, kg_snf: 0, avg_fat: 0, avg_snf: 0 };
    s.societies += 1; s.cans += r.cans; s.litres += r.litres; s.kg_fat += r.kg_fat; s.kg_snf += r.kg_snf;
    map.set(k, s);
  }
  for (const s of map.values()) {
    s.litres = r2(s.litres); s.kg_fat = r3(s.kg_fat); s.kg_snf = r3(s.kg_snf);
    s.avg_fat = weightedPct(s.kg_fat, s.litres); s.avg_snf = weightedPct(s.kg_snf, s.litres);
  }
  return [...map.values()];
}

/** Finds the login token in the portal's login response, whatever it is called. */
export function extractToken(body: unknown): string | null {
  const b = body as Record<string, unknown> | null;
  const d = (b?.data ?? null) as Record<string, unknown> | null;
  for (const v of [b?.token, b?.accessToken, b?.access_token, b?.jwt, d?.token, d?.accessToken, d?.access_token]) {
    if (typeof v === 'string' && v.split('.').length === 3) return v;
  }
  return null;
}

/** Expiry (epoch seconds) of a JWT, or null. */
export function tokenExpiry(token: string): number | null {
  try {
    const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { exp?: unknown };
    return typeof p.exp === 'number' ? p.exp : null;
  } catch { return null; }
}

export interface DayShiftRow { date: string; shift: string; cans: number; litres: number; kg_fat: number; kg_snf: number }
export interface DaySummary { date: string; cans: number; litres: number; am_litres: number; pm_litres: number; kg_fat: number; kg_snf: number; avg_fat: number; avg_snf: number }

/** One figure set per day (morning + evening, all BMCs given), with litre-weighted fat and SNF. Days with no milk are left out. */
export function summariseDays(rows: DayShiftRow[]): { days: DaySummary[]; totals: Omit<DaySummary, 'date'> } {
  const map = new Map<string, DaySummary>();
  const blank = (date: string): DaySummary => ({ date, cans: 0, litres: 0, am_litres: 0, pm_litres: 0, kg_fat: 0, kg_snf: 0, avg_fat: 0, avg_snf: 0 });
  const total = blank('');
  for (const r of rows) {
    const d = map.get(r.date) ?? blank(r.date);
    for (const t of [d, total]) {
      t.cans += Number(r.cans); t.litres += Number(r.litres);
      t.kg_fat += Number(r.kg_fat); t.kg_snf += Number(r.kg_snf);
      if (r.shift === 'M') t.am_litres += Number(r.litres); else t.pm_litres += Number(r.litres);
    }
    map.set(r.date, d);
  }
  const fin = (s: DaySummary) => {
    s.litres = r2(s.litres); s.am_litres = r2(s.am_litres); s.pm_litres = r2(s.pm_litres);
    s.avg_fat = weightedPct(s.kg_fat, s.litres); s.avg_snf = weightedPct(s.kg_snf, s.litres);
    s.kg_fat = Math.round(s.kg_fat * 1000) / 1000; s.kg_snf = Math.round(s.kg_snf * 1000) / 1000;
    return s;
  };
  const days = [...map.values()].map(fin).sort((a, b) => a.date.localeCompare(b.date));
  const { date: _d, ...totals } = fin(total);
  return { days, totals };
}
