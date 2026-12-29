/** The weighbridge slip of a tanker or a marketing vehicle, put together from what is already recorded. Pure functions. */

export interface Weight { kg: number; at: string | null; by: string | null }
export interface SlipSource {
  slip_no: number; unit_name: string; type: string; supplier: string | null; material: string | null; invoice_no: string | null; invoice_date: string | null;
  arrival_at: string | null; vehicle_no: string; driver: string | null; seal_no: string | null; fat_pct: number | null; snf_pct: number | null; litres: number | null;
  tare: Weight | null; gross: Weight | null; first: 'tare' | 'gross';
}
export interface Slip extends Omit<SlipSource, 'first'> { date: string | null; shift: number | null; shift_incharge: string | null; net_kg: number | null }

/** The date and time typed on a weighment form ("24/12/2026" or "2026-12-24", "02:14 PM", Indian time); null when either cannot be read. */
export function typedAt(date: unknown, time: unknown): string | null {
  const d = String(date ?? '').trim();
  const dmy = d.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const iso = dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : d.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  const m = String(time ?? '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!iso || !m) return null;
  const ap = (m[3] ?? '').toUpperCase();
  const hour = ap ? (Number(m[1]) % 12) + (ap === 'PM' ? 12 : 0) : Number(m[1]);
  const at = new Date(`${iso}T${String(hour).padStart(2, '0')}:${m[2]}:00+05:30`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** Shift 1 is 6 AM to 2 PM, 2 is 2 PM to 10 PM, 3 is the night (Indian time). */
export function shiftOf(at: string): number {
  const hour = new Date(new Date(at).getTime() + 330 * 60_000).getUTCHours();
  return hour >= 6 && hour < 14 ? 1 : hour >= 14 && hour < 22 ? 2 : 3;
}

/** The slip is dated and signed by the first weighment (before that, dated by the arrival); values fill in as they are recorded. */
export function weighmentSlip(s: SlipSource): Slip {
  const { first, ...rest } = s;
  const one = (first === 'tare' ? s.tare : s.gross) ?? s.tare ?? s.gross;
  return {
    ...rest,
    date: one?.at ?? s.arrival_at, shift: one?.at ? shiftOf(one.at) : null, shift_incharge: one?.by ?? null,
    net_kg: s.gross && s.tare ? Math.round((s.gross.kg - s.tare.kg) * 1000) / 1000 : null,
  };
}
