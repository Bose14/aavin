/** Pure rules of a vehicle trip (no database): which weighment comes first and which step may happen next. */
export type Direction = 'dispatch' | 'purchase';
export type Stage = 'at_gate' | 'first_weighed' | 'production_done' | 'second_weighed' | 'out' | 'cancelled';
export type Step = 'entry' | 'first_weight' | 'production' | 'second_weight' | 'gate_pass' | 'out';

/** Goods going out are weighed empty first (tare) and loaded (gross); goods coming in are weighed full first (gross). */
export const firstWeight = (d: Direction): 'tare' | 'gross' => (d === 'dispatch' ? 'tare' : 'gross');
export const secondWeight = (d: Direction): 'tare' | 'gross' => (d === 'dispatch' ? 'gross' : 'tare');

const AFTER: Record<Step, Stage> = { entry: 'at_gate', first_weight: 'first_weighed', production: 'production_done', second_weight: 'second_weighed', gate_pass: 'second_weighed', out: 'out' };
const BEFORE: Record<Step, Stage> = { entry: 'at_gate', first_weight: 'at_gate', production: 'first_weighed', second_weight: 'production_done', gate_pass: 'second_weighed', out: 'second_weighed' };
export const stageAfter = (s: Step): Stage => AFTER[s];
export const stageBefore = (s: Step): Stage => BEFORE[s];

/** The step a trip is waiting for, and who does it. */
/** Every vehicle, dispatch or purchase, needs a gate pass before it can go out; `ctx` tells the rule whether one has been issued. */
export function nextStep(stage: Stage, ctx?: { gatePassNo: string | null }): { step: Step; team: 'gate' } | null {
  if (stage === 'at_gate') return { step: 'first_weight', team: 'gate' };
  if (stage === 'first_weighed') return { step: 'production', team: 'gate' };
  if (stage === 'production_done') return { step: 'second_weight', team: 'gate' };
  if (stage === 'second_weighed') return ctx && !ctx.gatePassNo ? { step: 'gate_pass', team: 'gate' } : { step: 'out', team: 'gate' };
  return null;
}

export function netWeight(gross: number, tare: number): number {
  const n = Math.round((gross - tare) * 1000) / 1000;
  if (!(gross > 0) || !(tare > 0)) throw new Error('Enter the weight from the weighbridge.');
  if (n <= 0) throw new Error('The gross weight must be more than the tare weight.');
  return n;
}

/** A marketing vehicle is loaded in trays (crates). Tray size, weights, tolerance and shift end are norms a dairy sets in Unit Setup (lib/unitNorms.ts). */
/** What the loaded trays weigh: the milk and the trays themselves (`trayKg` = one full tray, nett = trays x that, as in the weighment sheet). */
export const trayWeightKg = (trays: number, trayKg: number): number => Math.round(trays * trayKg * 1000) / 1000;

export interface CrateAccount { crates_sent: number; crates_missing: number; crate_penalty: number; crate_rate: number }
/**
 * The crates a vehicle took out. Until the return is entered all of them are missing; the penalty is missing crates x rate.
 * The rate saved with the return is kept, so a later change of the rate does not alter it. Null for trips that took no crates.
 */
export function crateAccount(t: { direction: string; stage: string; crates: number | null; returned: number | null; savedRate: number | null }, unitRate: number): CrateAccount | null {
  const sent = t.crates ?? 0;
  if (t.direction !== 'dispatch' || sent <= 0 || !['production_done', 'second_weighed', 'out'].includes(t.stage)) return null;
  const rate = t.returned == null ? unitRate : t.savedRate ?? unitRate;
  const missing = Math.max(sent - (t.returned ?? 0), 0);
  return { crates_sent: sent, crates_missing: missing, crate_penalty: Math.round(missing * rate * 100) / 100, crate_rate: rate };
}
