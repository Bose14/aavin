/** Kg of one litre of milk, as used to prefill the dispatch weight at the gate. */
const DENSITY = 1.03;
/** A tanker's net weight this far from the expected kg is worth a second look. */
const TOLERANCE = 0.02;

export interface WeighWarning { kind: 'litres_as_kg' | 'short' | 'excess'; expectedKg: number; diffKg: number; diffPct: number }

/** Compares the net weight of a tanker with the litres loaded into it. A warning only: the weight can still be saved. */
export function checkNetWeight(netKg: number, litres: number): WeighWarning | null {
  if (!(netKg > 0) || !(litres > 0)) return null;
  const expectedKg = Math.round(litres * DENSITY);
  const diffKg = Math.round(netKg - expectedKg);
  const diffPct = (diffKg / expectedKg) * 100;
  // the same figure as the litres means the weights were worked out from litres, not read off the weighbridge
  const sameAsLitres = Math.abs(netKg - litres) <= Math.max(1, litres * 0.001);
  if (!sameAsLitres && Math.abs(diffKg) <= expectedKg * TOLERANCE) return null;
  return { kind: sameAsLitres ? 'litres_as_kg' : diffKg < 0 ? 'short' : 'excess', expectedKg, diffKg, diffPct };
}
