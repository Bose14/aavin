import { addDaysIso } from './format';

export type PeriodKey = 'this_week' | 'last_week' | 'this_month' | 'last_month';

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  this_week: 'This week',
  last_week: 'Last week',
  this_month: 'This month',
  last_month: 'Last month',
};

/** Monday of the week that holds `iso`. */
export function weekStart(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDaysIso(iso, -((dow + 6) % 7));
}

/** Date range of a period, up to `today` for the running week or month. */
export function periodRange(key: PeriodKey, today: string): { from: string; to: string } {
  const monthFirst = `${today.slice(0, 8)}01`;
  switch (key) {
    case 'this_week': return { from: weekStart(today), to: today };
    case 'last_week': { const s = addDaysIso(weekStart(today), -7); return { from: s, to: addDaysIso(s, 6) }; }
    case 'this_month': return { from: monthFirst, to: today };
    case 'last_month': { const to = addDaysIso(monthFirst, -1); return { from: `${to.slice(0, 8)}01`, to }; }
  }
}

/** The period a given one is normally compared with. */
export function defaultCompare(key: PeriodKey): PeriodKey {
  return key === 'this_week' ? 'last_week' : key === 'this_month' ? 'last_month' : key === 'last_week' ? 'this_week' : 'this_month';
}

export interface DayPoint { date: string; cans: number; litres: number; avg_fat: number; avg_snf: number }
export type Metric = 'litres' | 'cans' | 'avg_fat' | 'avg_snf';

/** Lines up two periods by day number so they can be drawn on one chart (day 1 against day 1). */
export function alignPeriods(a: { from: string; to: string; days: DayPoint[] }, b: { from: string; to: string; days: DayPoint[] }, metric: Metric) {
  const span = (r: { from: string; to: string }) => Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;
  const n = Math.max(span(a), span(b));
  const byDate = (days: DayPoint[]) => new Map(days.map((d) => [d.date, d]));
  const ma = byDate(a.days); const mb = byDate(b.days);
  return Array.from({ length: n }, (_, i) => {
    const da = addDaysIso(a.from, i); const db = addDaysIso(b.from, i);
    const va = i < span(a) ? ma.get(da) : undefined; const vb = i < span(b) ? mb.get(db) : undefined;
    return {
      day: i + 1,
      dateA: i < span(a) ? da : null, dateB: i < span(b) ? db : null,
      a: va ? va[metric] : null, b: vb ? vb[metric] : null,
    };
  });
}

/** "↑ 4.2% vs Last month" style label, or null when there is nothing to compare with. */
export function changeLabel(curr: number, prev: number, against: string, points = false): string | null {
  if (!prev) return null;
  if (points) { const d = curr - prev; return `${d >= 0 ? '↑' : '↓'} ${Math.abs(d).toFixed(2)} pts vs ${against}`; }
  const raw = ((curr - prev) / Math.abs(prev)) * 100;
  return `${curr >= prev ? '↑' : '↓'} ${Math.abs(raw).toFixed(1)}% vs ${against}`;
}
