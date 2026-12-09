/** A JSON object whose keys are not known up front (stage data, settings, compartments). Reads give `unknown`: narrow before use. */
export type JsonObject = Record<string, unknown>;

/** Safe deep read: `at(trip.stage_data, 'vehicle_exit', 'gate_pass_number')` is `trip.stage_data?.vehicle_exit?.gate_pass_number` without `any`. */
export function at(value: unknown, ...keys: Array<string | number>): unknown {
  let cur: unknown = value;
  for (const k of keys) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string | number, unknown>)[k];
  }
  return cur;
}

/** The value as an object (empty when it is not one), so keys can be read without a cast. */
export function asObject(value: unknown): JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : {};
}

/** The value as a list of objects (empty when it is not a list). */
export function asRows(value: unknown): JsonObject[] {
  return Array.isArray(value) ? (value as JsonObject[]) : [];
}

/** A database row whose columns the code does not list one by one. */
export type Row = Record<string, unknown>;
