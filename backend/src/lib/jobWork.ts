/**
 * Job work: material one side (the owner) gives the other (the converter) to make something from.
 * A side is a dairy of this app or an outside party. Pure rules: who may enter what, and the balance of a job.
 */
import { r3 } from './common';

export const JOB_KINDS = ['sent', 'received', 'used', 'made', 'returned', 'accepted'] as const;
export type JobKind = typeof JOB_KINDS[number];
export interface JobSides { owner_unit_id: number | null; converter_unit_id: number | null }
export interface JobLineQty { kind: JobKind; qty: number; cancelled: boolean }

/** The kinds of entry this dairy may make on a job: the owner sends and takes back, the converter does the rest. */
export function kindsFor(job: JobSides, unit: number): JobKind[] {
  // what the owner sends comes from the tanker dispatch, so it is never typed
  if (job.owner_unit_id === unit) return ['accepted'];
  if (job.converter_unit_id === unit) return ['received', 'used', 'made', 'returned'];
  return [];
}

export interface JobBalance { sent: number; received: number; used: number; made: number; returned: number; accepted: number; material_left: number; made_left: number; on_the_way: number; back_on_the_way: number }

export function jobBalance(job: JobSides, lines: JobLineQty[]): JobBalance {
  const sum = (k: JobKind) => r3(lines.filter((l) => !l.cancelled && l.kind === k).reduce((a, l) => a + Number(l.qty), 0));
  const t = { sent: sum('sent'), received: sum('received'), used: sum('used'), made: sum('made'), returned: sum('returned'), accepted: sum('accepted') };
  const inApp = job.converter_unit_id != null; // an outside converter records nothing here
  return {
    ...t,
    material_left: r3((inApp ? t.received : t.sent) - t.used),
    made_left: r3(t.made - t.returned),
    on_the_way: job.owner_unit_id != null && inApp ? r3(Math.max(0, t.sent - t.received)) : 0,
    back_on_the_way: job.owner_unit_id != null && inApp ? r3(Math.max(0, t.returned - t.accepted)) : 0,
  };
}

const show = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 3 });
/** Why this entry cannot be made, or null. */
export function entryProblem(job: JobSides, unit: number, kind: JobKind, qty: number, b: JobBalance): string | null {
  if (!kindsFor(job, unit).includes(kind)) return 'This entry is made by the other side of the job.';
  if (!(qty > 0)) return 'Enter the quantity.';
  if (kind === 'used' && qty > b.material_left + 0.0005) return `Only ${show(Math.max(0, b.material_left))} of the material is left.`;
  if (kind === 'returned' && qty > b.made_left + 0.0005) return `Only ${show(Math.max(0, b.made_left))} is made and not yet sent back.`;
  if (kind === 'accepted' && job.converter_unit_id != null && qty > b.back_on_the_way + 0.0005) return `Only ${show(Math.max(0, b.back_on_the_way))} has been sent back to you.`;
  return null;
}

export interface Dispatch { ref: string; date: string; destination: string; material: string; vehicle: string; dc_number: string; litres: number; fat_pct: number; snf_pct: number }

/** A tanker dispatch sent for conversion, as the material-sent entry of its job. */
export const dispatchLine = (d: Dispatch) => ({
  id: 0, kind: 'sent' as const, entry_date: d.date, product_name: d.material, unit: 'L', qty: r3(d.litres), fat_pct: d.fat_pct, snf_pct: d.snf_pct,
  remarks: [d.vehicle, d.dc_number && `DC ${d.dc_number}`].filter(Boolean).join(', '), cancelled: false, mine: false,
});
