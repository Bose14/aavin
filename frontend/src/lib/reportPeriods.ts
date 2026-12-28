/** Date ranges shared by the report filters (a From / To pair, a month or a year). */
export type DateBy = 'date' | 'month' | 'year';

/** The on-screen table (testing) covers up to a month; Excel downloads can cover up to a year. */
export const MAX_VIEW_DAYS = 31;
export const MAX_DOWNLOAD_DAYS = 366;

export const spanDays = (from: string, to: string) =>
  from && to ? Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1 : 0;

/** First to last day of a YYYY-MM month. */
export function monthRange(month: string): { from: string; to: string } {
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** 1 January to 31 December. */
export const yearRange = (year: string) => ({ from: `${year}-01-01`, to: `${year}-12-31` });
