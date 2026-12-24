/** Small helpers shared by the backend. Keep this file free of database or HTTP code. */

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD → DD/MM/YYYY */
export const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Number from a database value; null, '' and NaN become 0. */
export const num = (v: unknown) => (v == null || v === '' || Number.isNaN(Number(v)) ? 0 : Number(v));

/** Today's date in India (UTC+5:30) as YYYY-MM-DD. */
export const todayIst = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

/** Add (or subtract) whole days to a YYYY-MM-DD date. */
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** A joined table comes back as one object or a one-item list: the object either way. */
export const one = <T>(v: T | T[] | null | undefined): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);

/** True for a real calendar date written as YYYY-MM-DD (2026-02-30 is refused). */
export function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Longest date range a list or report may ask for, and the window used when no dates are given (same as MAX_DOWNLOAD_DAYS). */
export const MAX_RANGE_DAYS = 366;
export const DEFAULT_RANGE_DAYS = 366;

/** A date range the caller got wrong: answered with 400 and this message. */
export class DateRangeError extends Error {
  status = 400;
}

/**
 * Checked date range for list and report queries. Missing dates default to a window ending today (or on `from`
 * when that is later); malformed dates, a reversed range or a span over `maxDays` throw DateRangeError.
 */
export function dateRange(from: unknown, to: unknown, opts: { today?: string; defaultDays?: number; maxDays?: number } = {}): { from: string; to: string } {
  const given = (v: unknown) => v !== undefined && v !== null && v !== '';
  if ((given(from) && !isIsoDate(from)) || (given(to) && !isIsoDate(to))) throw new DateRangeError('Dates must be real dates in YYYY-MM-DD format.');
  const maxDays = opts.maxDays ?? MAX_RANGE_DAYS;
  const today = opts.today ?? todayIst();
  const f = given(from) ? (from as string) : null;
  let t = given(to) ? (to as string) : today;
  if (f && !given(to) && f > t) t = f;
  const start = f ?? addDays(t, -((opts.defaultDays ?? DEFAULT_RANGE_DAYS) - 1));
  if (start > t) throw new DateRangeError('From date must be on or before To date.');
  const days = Math.round((Date.parse(`${t}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
  if (days > maxDays) throw new DateRangeError(`Choose at most ${maxDays} days at a time.`);
  return { from: start, to: t };
}

/** Why the milk leaves, as chosen on the despatch forms. */
export const MILK_MODES = ['sales', 'conversion', 'own_use'] as const;
export type MilkMode = typeof MILK_MODES[number];
export const milkMode = (v: unknown): MilkMode | null => MILK_MODES.find((m) => m === v) ?? null;
const MILK_MODE_LABELS: Record<MilkMode, string> = { sales: 'Sales', conversion: 'Conversion', own_use: 'Own Dairy Use' };
/** As shown in the statements; '' when the despatch note carries none. */
export const milkModeLabel = (v: unknown): string => { const m = milkMode(v); return m ? MILK_MODE_LABELS[m] : ''; };
