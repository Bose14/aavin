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
