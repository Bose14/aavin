/**
 * Pure helpers for the portal milk sync (no network, no database).
 * The portal returns one row per BMC per day with morning and evening cans/litres.
 */
import { createHash } from 'node:crypto';

export interface PortalRow {
  bmc_code: string; bmc_name: string; collection_date: string;
  morning_cans: number | null; morning_litres: number | null; evening_cans: number | null; evening_litres: number | null;
}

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

/** Reads the portal's response. Rows without a BMC code or a valid date are skipped and counted. */
export function normalisePortalRows(raw: unknown): { rows: PortalRow[]; skipped: number } {
  if (!Array.isArray(raw)) return { rows: [], skipped: 0 };
  const rows: PortalRow[] = [];
  let skipped = 0;
  for (const r of raw as Array<Record<string, unknown>>) {
    const code = r?.bmccode == null ? '' : String(r.bmccode).trim();
    const date = typeof r?.date === 'string' ? r.date.slice(0, 10) : '';
    if (!code || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { skipped += 1; continue; }
    rows.push({
      bmc_code: code, bmc_name: String(r.bmcname ?? '').trim() || code, collection_date: date,
      morning_cans: num(r.morningtotalcans), morning_litres: num(r.morningtotallitres),
      evening_cans: num(r.eveningtotalcans), evening_litres: num(r.eveningtotallitres),
    });
  }
  return { rows, skipped };
}

export const rowKey = (r: { bmc_code: string; collection_date: string }) => `${r.bmc_code}|${r.collection_date}`;

/** Fingerprint of everything we store, so an unchanged row is recognised without comparing field by field. */
export function rowHash(r: PortalRow): string {
  return createHash('sha1')
    .update(JSON.stringify([r.bmc_name, r.morning_cans, r.morning_litres, r.evening_cans, r.evening_litres]))
    .digest('hex');
}

/** Splits incoming rows into new, changed and unchanged, against what is already stored (key -> stored hash). */
export function planUpsert<T extends PortalRow>(existing: Map<string, { id: number; row_hash: string }>, incoming: T[]) {
  const inserts: T[] = [];
  const updates: Array<{ id: number; row: T }> = [];
  let unchanged = 0;
  const seen = new Set<string>();
  for (const r of incoming) {
    const k = rowKey(r);
    if (seen.has(k)) continue; // the portal repeated a row within one response
    seen.add(k);
    const have = existing.get(k);
    if (!have) inserts.push(r);
    else if (have.row_hash !== rowHash(r)) updates.push({ id: have.id, row: r });
    else unchanged += 1;
  }
  return { inserts, updates, unchanged };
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
