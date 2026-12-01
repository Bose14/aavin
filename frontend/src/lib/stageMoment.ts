/**
 * The date and time a stage was recorded at, in the shape the plant forms use (DD/MM/YYYY and hh:mm AM/PM).
 * Uses what was typed on the form when it was saved, else the moment the stage was recorded (IST).
 */
export interface StageMoment { date: string; time: string; ampm: 'AM' | 'PM' }

const pad = (n: number) => String(n).padStart(2, '0');

function fromIso(iso: string): StageMoment | null {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return null;
  const ist = new Date(t.getTime() + 5.5 * 3600 * 1000);
  const h24 = ist.getUTCHours();
  return {
    date: `${pad(ist.getUTCDate())}/${pad(ist.getUTCMonth() + 1)}/${ist.getUTCFullYear()}`,
    time: `${pad(h24 % 12 || 12)}:${pad(ist.getUTCMinutes())}`,
    ampm: h24 >= 12 ? 'PM' : 'AM',
  };
}

export function stageMoment(trip: any, stageKey: string, dateKey: string, timeKey: string): StageMoment | null {
  const s = trip?.stage_data?.[stageKey];
  if (!s) return null;
  const base = typeof s.done_at === 'string' ? fromIso(s.done_at) : null;
  const dateText = typeof s[dateKey] === 'string' && s[dateKey].trim() ? s[dateKey].trim() : null;
  const m = typeof s[timeKey] === 'string' ? s[timeKey].match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i) : null;
  if (!base && !dateText && !m) return null;
  return {
    date: dateText ?? base?.date ?? '',
    time: m ? `${pad(Number(m[1]))}:${m[2]}` : base?.time ?? '',
    ampm: (m?.[3]?.toUpperCase() as 'AM' | 'PM' | undefined) ?? base?.ampm ?? 'AM',
  };
}
