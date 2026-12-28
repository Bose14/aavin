import { useState } from 'react';
import { getLocalTodayIso } from './format';
import { monthRange, yearRange } from './reportPeriods';
import type { DateBy } from './reportPeriods';

export const BY_OPTIONS: ReadonlyArray<readonly [DateBy, string, string]> = [['date', 'Date', 'தேதி'], ['month', 'Month', 'மாதம்'], ['year', 'Year', 'ஆண்டு']];

/** The years that can be picked: this one and the five before it. */
export const yearOptions = () => Array.from({ length: 6 }, (_, n) => String(Number(getLocalTodayIso().slice(0, 4)) - n));

/** The one date filter of the reports: a From / To pair, a month or a year. `range` is what to ask the server for. */
export function useDateRange(initial: { by: DateBy; from?: string; to?: string }) {
  const today = getLocalTodayIso();
  const [by, setBy] = useState<DateBy>(initial.by);
  const [from, setFrom] = useState(initial.from || `${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(initial.to || today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, setYear] = useState(today.slice(0, 4));
  const range = by === 'date' ? { from, to } : by === 'month' ? monthRange(month) : yearRange(year);
  return { by, setBy, from, setFrom, to, setTo, month, setMonth, year, setYear, range };
}
