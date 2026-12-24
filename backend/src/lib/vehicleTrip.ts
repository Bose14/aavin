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
/** A vehicle taking products out (dispatch) needs a gate pass before it can go out; `ctx` tells the rule whether one has been issued. */
export function nextStep(stage: Stage, ctx?: { direction: Direction; gatePassNo: string | null }): { step: Step; team: 'gate' | 'production' } | null {
  if (stage === 'at_gate') return { step: 'first_weight', team: 'gate' };
  if (stage === 'first_weighed') return { step: 'production', team: 'production' };
  if (stage === 'production_done') return { step: 'second_weight', team: 'gate' };
  if (stage === 'second_weighed') return ctx && ctx.direction === 'dispatch' && !ctx.gatePassNo ? { step: 'gate_pass', team: 'gate' } : { step: 'out', team: 'gate' };
  return null;
}

export function netWeight(gross: number, tare: number): number {
  const n = Math.round((gross - tare) * 1000) / 1000;
  if (!(gross > 0) || !(tare > 0)) throw new Error('Enter the weight from the weighbridge.');
  if (n <= 0) throw new Error('The gross weight must be more than the tare weight.');
  return n;
}

/** A marketing vehicle is loaded in trays (crates): one full tray (12 L of milk plus the tray itself) weighs 13.872 kg, as in the Vehicle Weighment sheet (nett = trays x 13.872; the empty crates are already on the vehicle at tare). */
export const TRAY_LITRES = 12;
export const TRAY_KG = 13.872;
/** The gross weighment may differ from tare + loaded products by this much (KG) before a reason is needed. */
export const GROSS_TOLERANCE_KG = 10;
/** What the loaded trays weigh: the milk and the trays themselves. */
export const trayWeightKg = (trays: number): number => Math.round(trays * TRAY_KG * 1000) / 1000;
