/**
 * Storage layer for tankers, trips, BMC loadings and plant stage records.
 *
 * Tables: tankers, tanker_trips, trip_loadings, trip_stages (see
 * supabase/migrations/20261122000100_tanker_trips.sql).
 *
 * The rows returned here use the same shape the gate / QC / unloading / BMC
 * screens have always received, so the forms and `enrichTankerRow` keep working
 * unchanged. Only the storage underneath is new.
 */
import { fetchAllPages, fetchAllByIds } from './paging';
import { supabase } from '../supabase';
import { idLookup } from './ids';
import type { PlantTeam, StageRecordItem, TankerStageKey } from './tankerJourney';
import { at } from './json';
import { DateRangeError, isIsoDate } from './common';
import type { Row } from './json';

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export const CELL_NAMES: Record<string, string> = {
  FC: 'Front Compartment (Comp 1)',
  MC: 'Middle Compartment (Comp 2)',
  BC: 'Rear Compartment',
};

const CELL_ORDER = ['FC', 'MC', 'BC'];

export function normalizeVehicle(value: string | null | undefined): string {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Form value -> stored milk type code. */
export function milkTypeToCode(label: string | null | undefined): string {
  const v = String(label ?? '').trim();
  if (!v || /raw\s*cow/i.test(v) || v.toUpperCase() === 'RCM') return 'RCM';
  if (/skim\s*separated/i.test(v) || v.toUpperCase() === 'SSM') return 'SSM';
  return v;
}

/** Stored milk type code -> label shown in the forms. */
export function milkTypeToLabel(code: string | null | undefined): string {
  if (!code || code === 'RCM') return 'Raw Cow Milk';
  return code === 'SSM' ? 'Skim Separated Milk' : code;
}

/** "10:30 PM" on a calendar date, as an IST timestamp. Falls back to `now`. */
export function istTimestamp(date: string | null | undefined, timeText?: string | null): string {
  const d = String(date ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return new Date().toISOString();
  const m = String(timeText ?? '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return new Date(`${d}T00:00:00+05:30`).toISOString();
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && hh < 12) hh += 12;
  if (ap === 'AM' && hh === 12) hh = 0;
  const stamp = `${d}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`;
  const t = new Date(stamp);
  return Number.isNaN(t.getTime()) ? new Date().toISOString() : t.toISOString();
}

/** MOR / EVE from the AM / PM of the dispatch time. */
export function shiftFromTime(timeText: string | null | undefined): 'MOR' | 'EVE' | null {
  const m = String(timeText ?? '').match(/\b(AM|PM)\b/i);
  if (!m) return null;
  return m[1].toUpperCase() === 'AM' ? 'MOR' : 'EVE';
}

function istClock(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return null;
  const ist = new Date(t.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(11, 16);
}

function num(v: unknown): number | null {
  return v == null || v === '' ? null : Number(v);
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

// ---------------------------------------------------------------------------
// Tankers (vehicle master)
// ---------------------------------------------------------------------------

export interface TankerCell {
  cell_key: 'FC' | 'MC' | 'BC';
  capacity_litres: number;
}

export interface TankerRecord {
  id: string;
  id_token: string;
  vehicle_number: string;
  contractor_name: string;
  from_date: string | null;
  vehicle_type: string | null;
  ownership_type: string | null;
  contract_period: string | null;
  number_of_cells: number;
  front_cell_capacity: number;
  middle_cell_capacity: number;
  back_cell_capacity: number;
  supplier_name: string;
  dairy_unit_id: string;
  is_active: boolean;
  driver_name: string | null;
  driver_phone: string | null;
  /** Route name shown in reports (e.g. "Rasipuram Route 1") */
  route_name: string | null;
  /** BMCs this tanker collects from; empty = any BMC of the dairy unit (older tankers) */
  route_bmc_ids: string[];
  route: { id: string; name: string }[];
  /** Where this tanker takes the milk (a row of dairy_destinations); null on tankers registered before destinations existed */
  destination_id: string | null;
  destination_code: string | null;
  destination_name: string | null;
  cells: TankerCell[];
  created_at: string;
}

/** Turn the registration form's cell fields into the stored cell list. */
export function cellsFromRegistration(input: {
  number_of_cells?: number | string | null;
  front_cell_capacity?: number | string | null;
  middle_cell_capacity?: number | string | null;
  back_cell_capacity?: number | string | null;
}): TankerCell[] {
  const n = Math.min(3, Math.max(1, Number(input.number_of_cells) || 1));
  const fc = Number(input.front_cell_capacity) || 0;
  const mc = Number(input.middle_cell_capacity) || 0;
  const bc = Number(input.back_cell_capacity) || 0;
  const cells: TankerCell[] = [];
  if (fc > 0) cells.push({ cell_key: 'FC', capacity_litres: fc });
  if (n === 3 && mc > 0) cells.push({ cell_key: 'MC', capacity_litres: mc });
  if (n >= 2 && bc > 0) cells.push({ cell_key: 'BC', capacity_litres: bc });
  return cells;
}

/** A tanker only has the cells it was registered with (2 cells: FC and BC; 3 cells: FC, MC and BC). */
export function assertCellsOnTanker(cells: TankerCell[], used: string[], vehicle: string): void {
  const have = new Set(cells.map((c) => String(c.cell_key)));
  const bad = [...new Set(used.map((k) => String(k).toUpperCase()))].filter((k) => !have.has(k));
  if (bad.length === 0) return;
  throw new DispatchError(`Tanker ${vehicle} has ${have.size} cell(s) (${[...have].join(', ')}); ${bad.join(', ')} cannot be used.`, 400);
}

export function shapeTanker(row: Record<string, any>): TankerRecord {
  const dest = Array.isArray(row.dairy_destinations) ? row.dairy_destinations[0] : row.dairy_destinations;
  const cells: TankerCell[] = Array.isArray(row.cells) ? row.cells : [];
  const cap = (k: string) => Number(cells.find((c) => c.cell_key === k)?.capacity_litres ?? 0);
  return {
    id: String(row.id),
    id_token: String(row.id_token ?? ''),
    vehicle_number: String(row.vehicle_number ?? ''),
    contractor_name: String(row.contractor_name ?? ''),
    from_date: row.from_date ?? null,
    vehicle_type: row.vehicle_type ?? null,
    ownership_type: row.ownership_type ?? null,
    contract_period: row.contract_period ?? null,
    number_of_cells: cells.length,
    front_cell_capacity: cap('FC'),
    middle_cell_capacity: cap('MC'),
    back_cell_capacity: cap('BC'),
    supplier_name: String(row.supplier_name ?? ''),
    dairy_unit_id: String(row.dairy_unit_id ?? ''),
    is_active: row.is_active !== false,
    driver_name: row.driver_name ?? null,
    driver_phone: row.driver_phone ?? null,
    route_name: row.route_name ?? null,
    route_bmc_ids: Array.isArray(row.route_bmc_ids) ? row.route_bmc_ids.map(String) : [],
    route: [],
    destination_id: row.destination_id != null ? String(row.destination_id) : null,
    destination_code: dest?.code ?? null,
    destination_name: dest?.name ?? null,
    cells,
    created_at: String(row.created_at ?? ''),
  };
}

/** Fill in the BMC names of each tanker's route (one query for all tankers). */
async function attachRouteNames(tankers: TankerRecord[]): Promise<TankerRecord[]> {
  const ids = [...new Set(tankers.flatMap((t) => t.route_bmc_ids))];
  if (ids.length === 0) return tankers;
  const { data, error } = await supabase.from('bmcs').select('id, name').in('id', ids);
  if (error) throw new Error(error.message);
  const names = new Map((data ?? []).map((b) => [String(b.id), String(b.name)]));
  return tankers.map((t) => ({
    ...t,
    route: t.route_bmc_ids.map((id) => ({ id, name: names.get(id) ?? id })),
  }));
}

export async function listTankers(dairyUnitId: string): Promise<TankerRecord[]> {
  const { data, error } = await supabase
    .from('tankers')
    .select('*, dairy_destinations(code, name)')
    .eq('dairy_unit_id', dairyUnitId)
    .eq('is_active', true)
    .order('vehicle_number');
  if (error) throw new Error(error.message);
  return attachRouteNames((data ?? []).map(shapeTanker));
}

export async function findTanker(dairyUnitId: string, vehicleNumber: string): Promise<TankerRecord | null> {
  const target = normalizeVehicle(vehicleNumber);
  if (!target) return null;
  const list = await listTankers(dairyUnitId);
  return list.find((t) => normalizeVehicle(t.vehicle_number) === target) ?? null;
}

export interface TankerRegistrationInput {
  vehicle_number: string;
  contractor_name: string;
  supplier_name: string;
  from_date?: string | null;
  vehicle_type?: string | null;
  number_of_cells?: number | string | null;
  front_cell_capacity?: number | string | null;
  middle_cell_capacity?: number | string | null;
  back_cell_capacity?: number | string | null;
  driver_name?: string | null;
  driver_phone?: string | null;
  route_name?: string | null;
  /** BMC ids the tanker collects from; required when registering a new tanker */
  route_bmc_ids?: (string | number)[] | null;
  /** Destination of the milk (dairy_destinations.id); required when the dairy unit has destinations */
  destination_id?: string | number | null;
}

export interface DairyDestination { id: string; code: string; name: string; /** the dairy unit's own destination (for example 'Namakkal Dairy' for Namakkal): the form's default */ is_default?: boolean }

/** The destination named after the dairy unit itself: the full unit name, else its first word ("Namakkal Test Dairy Unit" -> "Namakkal Dairy"). */
export function pickOwnDestination<T extends { name: string }>(unitName: string, dests: T[]): T | null {
  const unit = unitName.trim().toLowerCase();
  if (!unit) return null;
  const first = unit.split(/\s+/)[0];
  return dests.find((d) => d.name.toLowerCase().includes(unit)) ?? dests.find((d) => d.name.toLowerCase().includes(first)) ?? null;
}

/** The destinations a dairy unit sends milk to, in display order; the unit's own one is marked as the default. */
export async function listDestinations(dairyUnitId: string): Promise<DairyDestination[]> {
  const [res, unit] = await Promise.all([
    supabase.from('dairy_destinations').select('id, code, name').eq('dairy_unit_id', dairyUnitId).eq('is_active', true).order('sort_order').order('code'),
    supabase.from('dairy_units').select('name').eq('id', dairyUnitId).maybeSingle(),
  ]);
  if (res.error) throw new Error(res.error.message);
  const list = (res.data ?? []).map((d) => ({ id: String(d.id), code: String(d.code), name: String(d.name) }));
  const own = pickOwnDestination(String(unit.data?.name ?? ''), list);
  return list.map((d) => (own && d.id === own.id ? { ...d, is_default: true } : d));
}

/** Adds a destination to a dairy unit (the "+ Add destination" link on the dispatch form). */
export async function createDestination(dairyUnitId: string, input: { code?: unknown; name?: unknown }): Promise<DairyDestination> {
  const name = String(input.name ?? '').trim();
  const code = String(input.code ?? '').trim().toUpperCase();
  if (!name) throw new DispatchError('Enter the destination name', 400);
  if (!/^[A-Z0-9]{2,10}$/.test(code)) throw new DispatchError('The code must be 2 to 10 letters or digits (for example ND)', 400);
  const { data: last } = await supabase.from('dairy_destinations').select('sort_order').eq('dairy_unit_id', dairyUnitId).order('sort_order', { ascending: false }).limit(1);
  const sort = Number((last?.[0] as { sort_order?: number } | undefined)?.sort_order ?? 0) + 1;
  const { data, error } = await supabase.from('dairy_destinations')
    .insert({ dairy_unit_id: dairyUnitId, code, name, is_active: true, sort_order: sort }).select('id, code, name').single();
  if (error) {
    if (error.code === '23505') throw new DispatchError(`A destination with code ${code} already exists`, 409);
    throw new Error(error.message);
  }
  return { id: String(data.id), code: String(data.code), name: String(data.name) };
}

/** Keeps only valid BMC ids of this dairy unit; throws when one is unknown. */
async function validateRoute(dairyUnitId: string, ids: (string | number)[]): Promise<string[]> {
  const unique = [...new Set(ids.map(String))];
  if (unique.length === 0) return [];
  const { data, error } = await supabase.from('bmcs').select('id').eq('dairy_unit_id', dairyUnitId).in('id', unique);
  if (error) throw new Error(error.message);
  const ok = new Set((data ?? []).map((b) => String(b.id)));
  const bad = unique.filter((id) => !ok.has(id));
  if (bad.length) throw new DispatchError('Route contains a BMC that does not belong to this dairy unit');
  return unique;
}

/** Register a new tanker, or update the details of one that already exists. */
export async function saveTanker(dairyUnitId: string, input: TankerRegistrationInput): Promise<TankerRecord> {
  const cells = cellsFromRegistration(input);
  if (cells.length === 0) throw new DispatchError('At least one cell with a capacity is required');
  const total = cells.reduce((s, c) => s + c.capacity_litres, 0);
  const vehicle = input.vehicle_number.trim().toUpperCase();

  const existing = await findTanker(dairyUnitId, vehicle);
  const fields = {
    vehicle_number: vehicle,
    contractor_name: input.contractor_name.trim(),
    supplier_name: input.supplier_name.trim(),
    vehicle_type: input.vehicle_type?.trim() || null,
    from_date: input.from_date || null,
    cells,
    total_capacity_litres: total,
    driver_name: input.driver_name?.trim() || null,
    driver_phone: input.driver_phone?.trim() || null,
    route_name: input.route_name?.trim() || null,
  };
  const route = input.route_bmc_ids ? await validateRoute(dairyUnitId, input.route_bmc_ids) : null;
  if (!existing && (!route || route.length === 0)) throw new DispatchError('Select at least one BMC for the tanker route');
  const withRoute: Record<string, unknown> = route ? { ...fields, route_bmc_ids: route } : { ...fields };

  const destinations = await listDestinations(dairyUnitId);
  const wanted = input.destination_id != null && String(input.destination_id) !== '' ? String(input.destination_id) : null;
  if (wanted) {
    if (!destinations.some((d) => d.id === wanted)) throw new DispatchError('Select a destination of this dairy unit');
    withRoute.destination_id = wanted;
  } else if (!existing && destinations.length > 0) {
    throw new DispatchError('Select the destination of the tanker');
  }

  if (existing) {
    // Cells can only change while the tanker has no trip in progress
    const open = await getOpenTripForTanker(existing.id);
    const patch = open ? { ...withRoute, cells: undefined, total_capacity_litres: undefined } : withRoute;
    const { data, error } = await supabase.from('tankers').update(patch).eq('id', existing.id).eq('dairy_unit_id', dairyUnitId).select('*, dairy_destinations(code, name)').single();
    if (error) throw new Error(error.message);
    // A trip already loading without a destination takes the tanker's
    if (wanted) {
      await supabase.from('tanker_trips').update({ destination_id: wanted }).eq('tanker_id', existing.id).is('exited_at', null).is('destination_id', null);
    }
    return (await attachRouteNames([shapeTanker(data)]))[0];
  }

  const { data, error } = await supabase
    .from('tankers')
    .insert({ ...withRoute, dairy_unit_id: dairyUnitId })
    .select('*, dairy_destinations(code, name)')
    .single();
  if (error) {
    if (error.code === '23505') throw new DispatchError(`Tanker ${vehicle} is already registered`, 409);
    throw new Error(error.message);
  }
  return (await attachRouteNames([shapeTanker(data)]))[0];
}

export interface SimpleTankerCreateInput {
  vehicle_number: string;
  ownership_type?: string | null;
  contractor_name: string;
  from_date: string;
  vehicle_type?: 'Registered' | 'Unregistered' | string | null;
  vehicle_capacity_kg: number;
  number_of_cells: 1 | 2 | 3;
  supplier_name: string;
  contract_period?: string | null;
}

/** Create a new tanker from the Admin "Create Tanker" dialog without requiring route/destination upfront. */
export async function createSimpleTanker(dairyUnitId: string, input: SimpleTankerCreateInput): Promise<TankerRecord> {
  const vehicle = input.vehicle_number.trim().toUpperCase();
  const numCells = Number(input.number_of_cells);
  const totalCap = Number(input.vehicle_capacity_kg);
  if (!vehicle) throw new DispatchError('Vehicle No is required');
  if (!input.contractor_name?.trim()) throw new DispatchError('Contractor is required');
  if (!input.supplier_name?.trim()) throw new DispatchError('UNION is required');
  if (!input.from_date?.trim()) throw new DispatchError('From Date is required');
  if (!Number.isFinite(totalCap) || totalCap <= 0) throw new DispatchError('Vehicle Capacity(Kgs) is required');
  if (![1, 2, 3].includes(numCells)) throw new DispatchError('No.of Cells must be 1, 2, or 3');

  const existing = await findTanker(dairyUnitId, vehicle);
  if (existing) {
    throw new DispatchError(`Tanker ${vehicle} is already registered`, 409);
  }

  const perCell = Math.floor(totalCap / numCells);
  const remainder = totalCap - perCell * numCells;
  const frontCap = perCell + remainder;
  const middleCap = numCells === 3 ? perCell : 0;
  const backCap = numCells >= 2 ? perCell : 0;

  const cells = cellsFromRegistration({
    number_of_cells: numCells as 1 | 2 | 3,
    front_cell_capacity: frontCap,
    middle_cell_capacity: middleCap,
    back_cell_capacity: backCap,
  });

  const baseRow: Record<string, unknown> = {
    vehicle_number: vehicle,
    contractor_name: input.contractor_name.trim(),
    supplier_name: input.supplier_name.trim(),
    vehicle_type: input.vehicle_type?.trim() || null,
    from_date: input.from_date.trim(),
    cells,
    total_capacity_litres: totalCap,
    dairy_unit_id: dairyUnitId,
  };

  const extendedRow: Record<string, unknown> = {
    ...baseRow,
    ...(input.ownership_type ? { ownership_type: input.ownership_type.trim() } : {}),
    ...(input.contract_period?.trim() ? { contract_period: input.contract_period.trim() } : {}),
  };

  let { data, error } = await supabase
    .from('tankers')
    .insert(extendedRow)
    .select('*, dairy_destinations(code, name)')
    .single();

  // If the optional columns migration hasn't been applied yet, retry with the core columns
  if (error && (error.message.includes('ownership_type') || error.message.includes('contract_period'))) {
    const retry = await supabase
      .from('tankers')
      .insert(baseRow)
      .select('*, dairy_destinations(code, name)')
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    if (error.code === '23505') throw new DispatchError(`Tanker ${vehicle} is already registered`, 409);
    throw new Error(error.message);
  }
  return (await attachRouteNames([shapeTanker(data)]))[0];
}

/** Edit a tanker with the same fields as the Create Tanker form (the vehicle number stays as it is). */
export async function updateSimpleTanker(dairyUnitId: string, tankerId: string, input: Omit<SimpleTankerCreateInput, 'vehicle_number'>): Promise<TankerRecord> {
  const numCells = Number(input.number_of_cells);
  const totalCap = Number(input.vehicle_capacity_kg);
  if (!input.contractor_name?.trim()) throw new DispatchError('Contractor is required');
  if (!input.supplier_name?.trim()) throw new DispatchError('UNION is required');
  if (!input.from_date?.trim()) throw new DispatchError('From Date is required');
  if (!Number.isFinite(totalCap) || totalCap <= 0) throw new DispatchError('Vehicle Capacity(Kgs) is required');
  if (![1, 2, 3].includes(numCells)) throw new DispatchError('No.of Cells must be 1, 2, or 3');

  const existing = (await listTankers(dairyUnitId)).find((t) => t.id === String(tankerId));
  if (!existing) throw new DispatchError('Tanker not found', 404);

  const patch: Record<string, unknown> = {
    contractor_name: input.contractor_name.trim(),
    supplier_name: input.supplier_name.trim(),
    vehicle_type: input.vehicle_type?.trim() || null,
    from_date: input.from_date.trim(),
    ownership_type: input.ownership_type?.trim() || null,
    contract_period: input.contract_period?.trim() || null,
  };
  const existingTotal = existing.cells.reduce((sum, c) => sum + Number(c.capacity_litres || 0), 0);
  if (numCells !== existing.number_of_cells || totalCap !== existingTotal) {
    // capacity or cells changed: split the vehicle capacity again (otherwise the saved cell capacities stay)
    const perCell = Math.floor(totalCap / numCells);
    patch.cells = cellsFromRegistration({
      number_of_cells: numCells as 1 | 2 | 3,
      front_cell_capacity: perCell + (totalCap - perCell * numCells),
      middle_cell_capacity: numCells === 3 ? perCell : 0,
      back_cell_capacity: numCells >= 2 ? perCell : 0,
    });
    patch.total_capacity_litres = totalCap;
  }

  // A trip keeps its own copy of the tanker's cells, so a trip still on the road or in the plant must follow the change
  const newCells = patch.cells as TankerCell[] | undefined;
  let openTripIds: number[] = [];
  if (newCells) {
    const { data: trips, error: tErr } = await supabase.from('tanker_trips').select('id').eq('tanker_id', existing.id).is('exited_at', null).neq('status', 'cancelled');
    if (tErr) throw new Error(tErr.message);
    openTripIds = (trips ?? []).map((t) => Number(t.id));
    if (openTripIds.length > 0) {
      const { data: used, error: uErr } = await supabase.from('trip_loadings').select('cell_key').in('trip_id', openTripIds);
      if (uErr) throw new Error(uErr.message);
      const keep = new Set(newCells.map((c) => c.cell_key));
      const lost = [...new Set((used ?? []).map((r) => String(r.cell_key)))].filter((k) => !keep.has(k as TankerCell['cell_key']));
      if (lost.length > 0) throw new DispatchError(`This tanker has milk loaded in cell ${lost.join(', ')} on a trip that is not finished, so its cells cannot be reduced yet.`, 409);
    }
  }

  const { error } = await supabase.from('tankers').update(patch).eq('id', existing.id).eq('dairy_unit_id', dairyUnitId);
  if (error) throw new Error(error.message);
  if (newCells && openTripIds.length > 0) {
    const { error: cErr } = await supabase.from('tanker_trips').update({ cells: newCells }).in('id', openTripIds).eq('dairy_unit_id', dairyUnitId);
    if (cErr) throw new Error(cErr.message);
  }
  const saved = (await listTankers(dairyUnitId)).find((t) => t.id === existing.id);
  if (!saved) throw new DispatchError('Tanker not found', 404);
  return saved;
}

async function getOpenTripForTanker(tankerId: string): Promise<{ id: string } | null> {
  const { data } = await supabase
    .from('tanker_trips')
    .select('id')
    .eq('tanker_id', tankerId)
    .is('exited_at', null)
    .neq('status', 'cancelled')
    .maybeSingle();
  return data ? { id: String(data.id) } : null;
}

// ---------------------------------------------------------------------------
// Trips: loading rows -> legacy shape
// ---------------------------------------------------------------------------

export interface LoadingRow {
  id: string;
  /** Present on rows read from the database. */
  trip_id?: string | number;
  bmc_id: string;
  cell_key: string;
  dc_number: string;
  outlet_seal_no: string | null;
  cell_seal_no: string | null;
  valve_seal_no?: string | null;
  advice_no?: string | null;
  cob?: string | null;
  shift: string | null;
  milk_type: string | null;
  quantity_litres: number | string;
  fat_pct: number | string | null;
  snf_pct: number | string | null;
  temperature: number | string | null;
  dispatch_time_text: string | null;
  dispatch_at: string;
  bmcs?: { name: string; bmc_code: string } | null;
}

export interface StageRow {
  id: string;
  /** Present on rows read from the database. */
  trip_id?: string | number;
  stage_key: TankerStageKey;
  team: PlantTeam;
  status: 'done' | 'rejected' | 'skipped';
  done_by: string | null;
  done_by_name: string | null;
  done_at: string;
  data: Record<string, unknown> | null;
}

function weighted(rows: LoadingRow[], field: 'fat_pct' | 'snf_pct'): number | null {
  let qty = 0;
  let sum = 0;
  for (const r of rows) {
    const v = num(r[field]);
    if (v == null) continue;
    const q = Number(r.quantity_litres) || 0;
    qty += q;
    sum += q * v;
  }
  return qty > 0 ? round2(sum / qty) : null;
}

function bmcLabel(l: LoadingRow): string {
  const b = l.bmcs;
  return b?.name ? `${b.name}${b.bmc_code ? ` [${b.bmc_code}]` : ''}` : 'BMC';
}

function joinUnique(values: Array<string | null | undefined>): string | null {
  const out: string[] = [];
  for (const v of values) {
    const s = String(v ?? '').trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out.length ? out.join(', ') : null;
}

/**
 * One compartment entry per BMC per cell (a cell shared by two BMCs shows as two entries,
 * each with its own BMC, DC number and quality), in loading order.
 */
/** One filled compartment of a tanker: a cell loaded with milk from one BMC on one DC. */
export interface Compartment {
  compartment_no: number; compartment_name: string; key: string; cell_key: TankerCell['cell_key']; cell: TankerCell['cell_key'];
  quantity_litres: number; capacity_litres: TankerCell['capacity_litres']; fat_pct: number | null; snf_pct: number | null;
  seal_number: string | null; valve_seal_no: string | null; advice_no: string | null; cob: string | null; milk_type: ReturnType<typeof milkTypeToLabel>;
  temperature: number | null; bmc_id: string; bmc_name: string; dc_number: string;
  /** Ids of the loading rows (trip_loadings.id) this compartment is made of: corrections address rows by these */
  loading_ids: string[];
}

export function buildCompartments(cells: TankerCell[], loadings: LoadingRow[]): Compartment[] {
  const order = [...cells].sort((a, b) => CELL_ORDER.indexOf(a.cell_key) - CELL_ORDER.indexOf(b.cell_key));
  const groups = new Map<string, LoadingRow[]>();
  for (const l of loadings) {
    const key = `${l.cell_key}|${l.bmc_id}|${l.dc_number}`;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const out: Compartment[] = [];
  for (const [cellIdx, cell] of order.entries()) {
    for (const [key, rows] of groups) {
      if (!key.startsWith(`${cell.cell_key}|`)) continue;
      const last = rows[rows.length - 1];
      out.push({
        compartment_no: cellIdx + 1,
        compartment_name:
          cell.cell_key === 'BC'
            ? order.length === 3 ? 'Rear Compartment (Comp 3)' : 'Rear Compartment (Comp 2)'
            : CELL_NAMES[cell.cell_key],
        key: `${cell.cell_key}|${last.bmc_id}|${last.dc_number}`,
        cell_key: cell.cell_key,
        cell: cell.cell_key,
        quantity_litres: round2(rows.reduce((s, r) => s + Number(r.quantity_litres), 0)),
        capacity_litres: cell.capacity_litres,
        fat_pct: weighted(rows, 'fat_pct'),
        snf_pct: weighted(rows, 'snf_pct'),
        seal_number: last.cell_seal_no,
        valve_seal_no: last.valve_seal_no ?? null,
        advice_no: last.advice_no ?? null,
        cob: last.cob ?? null,
        milk_type: milkTypeToLabel(last.milk_type),
        temperature: num(last.temperature),
        bmc_id: String(last.bmc_id),
        bmc_name: bmcLabel(last),
        dc_number: last.dc_number,
        loading_ids: rows.map((r) => String(r.id)),
      });
    }
  }
  return out;
}

/** One entry per BMC dispatch (BMC + DC number). */
export function buildBmcDispatches(trip: Record<string, any>, loadings: LoadingRow[]) {
  const groups = new Map<string, LoadingRow[]>();
  for (const l of loadings) {
    const key = `${l.bmc_id}|${l.dc_number}`;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const cells: TankerCell[] = trip.cells ?? [];
  return [...groups.values()].map((rows) => {
    const first = rows[0];
    return {
      bmc_id: String(first.bmc_id),
      unit_name: bmcLabel(first),
      dc_number: first.dc_number,
      quantity_dispatched: round2(rows.reduce((s, r) => s + Number(r.quantity_litres), 0)),
      dispatch_time: first.dispatch_time_text,
      seal_number: first.outlet_seal_no,
      driver_name: trip.driver_name ?? null,
      driver_phone: trip.driver_phone ?? null,
      compartments: buildCompartments(cells, rows),
      created_at: first.dispatch_at,
    };
  });
}

/** The latest record of each stage (a failed CIP can be followed by a passing one). */
export function latestStages(stages: StageRow[]): StageRow[] {
  const byKey = new Map<string, StageRow>();
  for (const s of [...stages].sort((a, b) => (a.done_at < b.done_at ? -1 : a.done_at > b.done_at ? 1 : Number(a.id) - Number(b.id)))) {
    byKey.set(s.stage_key, s);
  }
  return [...byKey.values()];
}

export function toStageRecordItems(stages: StageRow[]): StageRecordItem[] {
  return latestStages(stages).map((s) => ({
    stage_name: s.stage_key,
    team: s.team,
    status: s.status,
    stage_data: (s.data ?? {}) as Record<string, unknown>,
    done_by: s.done_by,
    done_by_name: s.done_by_name,
    done_at: s.done_at,
  }));
}

export type LegacyTripRow = Record<string, any>;

/** Build the row the forms and `enrichTankerRow` expect from the new tables. */
export function shapeTrip(trip: Record<string, any>, loadings: LoadingRow[], stages: StageRow[]): LegacyTripRow {
  const cells: TankerCell[] = Array.isArray(trip.cells) ? trip.cells : [];
  const sortedLoadings = [...loadings].sort((a, b) => (a.dispatch_at < b.dispatch_at ? -1 : a.dispatch_at > b.dispatch_at ? 1 : Number(a.id) - Number(b.id)));
  const first = sortedLoadings[0];
  const compartments = buildCompartments(cells, sortedLoadings);
  const bmcDispatches = buildBmcDispatches(trip, sortedLoadings);
  const dcNumber = joinUnique(sortedLoadings.map((l) => l.dc_number));
  const chosen = Array.isArray(trip.dairy_destinations) ? trip.dairy_destinations[0] : trip.dairy_destinations;
  const destination = chosen?.name ? String(chosen.name) : trip.dairy_units?.name ? `${trip.dairy_units.name} Dairy` : 'Dairy';
  const loaded = round2(sortedLoadings.reduce((s, l) => s + Number(l.quantity_litres), 0));
  const dispatchFat = weighted(sortedLoadings, 'fat_pct');
  const dispatchSnf = weighted(sortedLoadings, 'snf_pct');
  const ampm = String(first?.dispatch_time_text ?? '').match(/\b(AM|PM)\b/i)?.[1]?.toUpperCase() ?? null;

  const stageData: Record<string, any> = {
    driver_name: trip.driver_name ?? null,
    driver_phone: trip.driver_phone ?? null,
    seal_number: first?.outlet_seal_no ?? null,
    dispatch_time: first?.dispatch_time_text ?? null,
    dispatch_ampm: ampm,
    destination,
    quantity_dispatched: loaded,
    bmc_dispatches: bmcDispatches,
    ...(dcNumber ? { dc_number: dcNumber } : {}),
    ...(compartments.length > 0 ? { compartments } : {}),
    ...(dispatchFat != null ? { dispatch_fat_pct: dispatchFat } : {}),
    ...(dispatchSnf != null ? { dispatch_snf_pct: dispatchSnf } : {}),
  };
  for (const s of latestStages(stages)) {
    stageData[s.stage_key] = {
      ...(s.data ?? {}),
      status: s.status,
      done_by: s.done_by,
      done_by_name: s.done_by_name,
      done_at: s.done_at,
    };
  }

  return {
    id: String(trip.id),
    id_token: trip.id_token,
    dairy_unit_id: String(trip.dairy_unit_id),
    tanker_id: String(trip.tanker_id),
    bmc_id: first ? String(first.bmc_id) : null,
    bmcs: first?.bmcs ?? null,
    date: trip.trip_date,
    tanker_number: trip.tankers?.vehicle_number ?? '',
    driver_name: trip.driver_name ?? null,
    driver_phone: trip.driver_phone ?? null,
    dc_number: dcNumber,
    seal_number: first?.outlet_seal_no ?? null,
    dispatch_time: first?.dispatch_time_text ?? null,
    dispatch_ampm: ampm,
    quantity_dispatched: loaded,
    destination,
    destination_id: trip.destination_id != null ? String(trip.destination_id) : null,
    dispatch_fat_pct: dispatchFat,
    dispatch_snf_pct: dispatchSnf,
    compartments,
    cells,
    gross_weight_kg: num(trip.gross_weight_kg),
    tare_weight_kg: num(trip.tare_weight_kg),
    net_weight_kg: num(trip.net_weight_kg),
    received_qty: num(trip.received_litres),
    receipt_time: istClock(trip.exited_at),
    received_fat_pct: num(trip.received_fat_pct),
    received_snf_pct: num(trip.received_snf_pct),
    qc_status: trip.qc_status ?? null,
    cip_status: trip.cip_status ?? null,
    trip_status: trip.status,
    gate_pass: trip.gate_pass || stageData.gate_pass || at(stageData.cip_completed, 'gate_pass') || null,
    gate_pass_no: trip.gate_pass_no || stageData.gate_pass?.gate_pass_no || at(stageData.cip_completed, 'gate_pass', 'gate_pass_no') || null,
    stage_data: {
      ...stageData,
      gate_pass: stageData.gate_pass || trip.gate_pass || at(stageData.cip_completed, 'gate_pass') || undefined,
    },
    created_at: trip.created_at,
  };
}

// ---------------------------------------------------------------------------
// Trips: queries
// ---------------------------------------------------------------------------

const TRIP_SELECT = '*, tankers(id, id_token, vehicle_number), dairy_units(id, id_token, name), dairy_destinations(id, code, name)';

export interface TripQuery {
  dairyUnitId: string;
  from?: string;
  to?: string;
  /** Only trips that carry milk from this BMC. */
  bmcId?: string | null;
  /** Numeric id or id_token. */
  tripKey?: string;
  /** Only trips that have not left the dairy unit yet. */
  openOnly?: boolean;
}

export interface TripsResult {
  rows: LegacyTripRow[];
  stages: Record<string, StageRecordItem[]>;
}

export async function fetchTrips(q: TripQuery): Promise<TripsResult> {
  let tripIds: string[] | null = null;

  if (q.bmcId) {
    const { data, error } = await fetchAllPages<{ trip_id: string }>((a, b) =>
      supabase.from('trip_loadings').select('trip_id').eq('bmc_id', q.bmcId!).order('id').range(a, b) as never,
    );
    if (error) throw new Error(error.message);
    tripIds = [...new Set((data ?? []).map((r) => String(r.trip_id)))];
    if (tripIds.length === 0) return { rows: [], stages: {} };
  }

  const tripKey = q.tripKey ? idLookup(q.tripKey) : null;
  if (q.tripKey && !tripKey) return { rows: [], stages: {} };
  // Only checked dates may go into the PostgREST filter text below
  if ((q.from && !isIsoDate(q.from)) || (q.to && !isIsoDate(q.to))) throw new DateRangeError('Dates must be real dates in YYYY-MM-DD format.');

  const buildTripQuery = (idChunk: string[] | null) => {
  let query = supabase.from('tanker_trips').select(TRIP_SELECT).eq('dairy_unit_id', q.dairyUnitId).neq('status', 'cancelled');
  if (idChunk) query = query.in('id', idChunk);
  if (q.from && q.to) {
    const fromIso = new Date(`${q.from}T00:00:00+05:30`).toISOString();
    const toIso = new Date(`${q.to}T23:59:59.999+05:30`).toISOString();
    query = query.or(
      `and(trip_date.gte.${q.from},trip_date.lte.${q.to}),and(entered_at.gte.${fromIso},entered_at.lte.${toIso}),and(exited_at.gte.${fromIso},exited_at.lte.${toIso}),and(created_at.gte.${fromIso},created_at.lte.${toIso}),and(status.neq.exited,status.neq.cancelled)`,
    );
  } else if (q.from) {
    const fromIso = new Date(`${q.from}T00:00:00+05:30`).toISOString();
    query = query.or(
      `trip_date.gte.${q.from},entered_at.gte.${fromIso},exited_at.gte.${fromIso},created_at.gte.${fromIso},and(status.neq.exited,status.neq.cancelled)`,
    );
  } else if (q.to) {
    const toIso = new Date(`${q.to}T23:59:59.999+05:30`).toISOString();
    query = query.or(`trip_date.lte.${q.to},entered_at.lte.${toIso},exited_at.lte.${toIso},created_at.lte.${toIso}`);
  }
  if (q.openOnly) query = query.is('exited_at', null);
  if (tripKey) query = query.eq(tripKey.column, tripKey.value);
  return query.order('trip_date', { ascending: false }).order('id', { ascending: false });
  };

  // A BMC filter can match thousands of trip ids: chunk them so the URL stays short, page each chunk,
  // then restore the overall newest-first order.
  const { data: trips, error } = tripIds
    ? await fetchAllByIds<Row>(tripIds, (c, a, b) => buildTripQuery(c).range(a, b) as never)
    : await fetchAllPages<Row>((a, b) => buildTripQuery(null).range(a, b) as never);
  if (error) throw new Error(error.message);
  if (!trips || trips.length === 0) return { rows: [], stages: {} };
  if (tripIds && tripIds.length > 150) {
    trips.sort((x: Row, y: Row) => String(y.trip_date).localeCompare(String(x.trip_date)) || String(y.id).localeCompare(String(x.id)));
  }

  const ids = trips.map((t: Row) => String(t.id));
  const [loadRes, stageRes] = await Promise.all([
    fetchAllByIds<LoadingRow>(ids, (c, a, b) => supabase.from('trip_loadings').select('*, bmcs(name, bmc_code)').in('trip_id', c).order('id').range(a, b) as never),
    fetchAllByIds<StageRow>(ids, (c, a, b) => supabase.from('trip_stages').select('*').in('trip_id', c).order('done_at').order('id').range(a, b) as never),
  ]);
  if (loadRes.error) throw new Error(loadRes.error.message);
  if (stageRes.error) throw new Error(stageRes.error.message);

  const loadingsByTrip = new Map<string, LoadingRow[]>();
  for (const l of loadRes.data ?? []) {
    const k = String(l.trip_id);
    loadingsByTrip.set(k, [...(loadingsByTrip.get(k) ?? []), l]);
  }
  const stagesByTrip = new Map<string, StageRow[]>();
  for (const s of stageRes.data ?? []) {
    const k = String(s.trip_id);
    stagesByTrip.set(k, [...(stagesByTrip.get(k) ?? []), s]);
  }

  const rows: LegacyTripRow[] = [];
  const stages: Record<string, StageRecordItem[]> = {};
  for (const t of trips) {
    const id = String(t.id);
    const tripStages = stagesByTrip.get(id) ?? [];
    rows.push(shapeTrip(t, loadingsByTrip.get(id) ?? [], tripStages));
    stages[id] = toStageRecordItems(tripStages);
  }
  return { rows, stages };
}

export async function fetchTrip(
  dairyUnitId: string,
  tripKey: string,
  bmcId?: string | null,
): Promise<{ row: LegacyTripRow; stages: StageRecordItem[] } | null> {
  const { rows, stages } = await fetchTrips({ dairyUnitId, tripKey, bmcId });
  const row = rows[0];
  return row ? { row, stages: stages[row.id] ?? [] } : null;
}

// ---------------------------------------------------------------------------
// Trips: writes
// ---------------------------------------------------------------------------

export interface DispatchInput {
  tankerId: string;
  bmcId: string;
  dcNumber: string;
  outletSealNo?: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  dispatchTimeText?: string | null;
  tripDate: string;
  userId?: string | null;
  clientRequestId?: string | null;
  loadings: Array<{
    cell_key: string;
    quantity_litres: number;
    fat_pct?: number | null;
    snf_pct?: number | null;
    temperature?: number | null;
    milk_type?: string | null;
    seal_number?: string | null;
  }>;
}

export class DispatchError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** One atomic BMC dispatch: finds or starts the tanker's trip and checks cell capacity. */
export async function dispatchToTanker(input: DispatchInput): Promise<string> {
  const payload = {
    tanker_id: input.tankerId,
    bmc_id: input.bmcId,
    dc_number: input.dcNumber,
    outlet_seal_no: input.outletSealNo ?? null,
    driver_name: input.driverName ?? null,
    driver_phone: input.driverPhone ?? null,
    dispatch_time_text: input.dispatchTimeText ?? null,
    shift: shiftFromTime(input.dispatchTimeText),
    dispatch_at: istTimestamp(input.tripDate, input.dispatchTimeText),
    trip_date: input.tripDate,
    created_by: input.userId ?? null,
    client_request_id: input.clientRequestId ?? null,
    loadings: input.loadings.map((l) => ({
      ...l,
      milk_type: milkTypeToCode(l.milk_type),
    })),
  };
  const { data, error } = await supabase.rpc('dispatch_to_tanker', { p: payload });
  if (error) {
    if (error.code === 'P0001') throw new DispatchError(error.message, 400);
    if (error.code === '23505') {
      throw new DispatchError('This DC number is already recorded for that cell on this trip', 409);
    }
    throw new Error(error.message);
  }
  return String(data);
}

/**
 * The destination chosen on a BMC dispatch form: checked against this dairy unit's destinations (null when none was chosen).
 * Throws a 400 for an unknown one, so a note is never saved with a wrong destination.
 */
export async function resolveDestinationId(dairyUnitId: string, raw: unknown): Promise<string | null> {
  const wanted = raw != null && String(raw).trim() !== '' ? String(raw).trim() : null;
  if (!wanted) return null;
  const destinations = await listDestinations(dairyUnitId);
  if (!destinations.some((d) => d.id === wanted)) throw new DispatchError('Select a destination of this dairy unit', 400);
  return wanted;
}

/** Puts the destination on the trip a dispatch note created. With onlyIfEmpty a trip that already has one (an earlier BMC chose it) keeps it. */
export async function setTripDestination(dairyUnitId: string, tripId: string, destinationId: string | null, onlyIfEmpty = false): Promise<void> {
  if (!destinationId) return;
  let q = supabase.from('tanker_trips').update({ destination_id: destinationId }).eq('id', tripId).eq('dairy_unit_id', dairyUnitId);
  if (onlyIfEmpty) q = q.is('destination_id', null);
  const { error } = await q;
  if (error) throw new Error(error.message);
}

export interface ReceiptNoteInput {
  tankerId: string;
  dcNumber: string;
  routeName: string | null;
  driverName: string;
  driverPhone: string | null;
  tripDate: string;
  dispatchTimeText: string | null;
  enteredAt: string;
  outletSealNo: string;
  milkType: string | null;
  lines: Array<{
    bmc_id: string;
    advice_no: string | null;
    loadings: Array<{
      cell_key: string;
      quantity_litres: number;
      fat_pct: number | null;
      snf_pct: number | null;
      temperature: number | null;
      cob: string | null;
      manhole_seal_no: string | null;
      valve_seal_no: string | null;
    }>;
  }>;
  stageData: Record<string, unknown>;
  userId?: string | null;
  userName?: string | null;
  clientRequestId?: string | null;
}

/** Creates the trip, every BMC's loadings and the gate entry of one despatch note in a single database call. */
export async function receiveTankerNote(input: ReceiptNoteInput): Promise<string> {
  const payload = {
    tanker_id: input.tankerId,
    dc_number: input.dcNumber,
    route_name: input.routeName,
    driver_name: input.driverName,
    driver_phone: input.driverPhone,
    trip_date: input.tripDate,
    dispatch_time_text: input.dispatchTimeText,
    dispatch_at: istTimestamp(input.tripDate, input.dispatchTimeText),
    shift: shiftFromTime(input.dispatchTimeText),
    entered_at: input.enteredAt,
    outlet_seal_no: input.outletSealNo,
    milk_type: input.milkType ? milkTypeToCode(input.milkType) : null,
    lines: input.lines.map((l) => ({
      bmc_id: l.bmc_id,
      advice_no: l.advice_no,
      loadings: l.loadings.map((x) => ({ ...x })),
    })),
    stage_data: input.stageData,
    created_by: input.userId ?? null,
    done_by_name: input.userName ?? null,
    client_request_id: input.clientRequestId ?? null,
  };
  const { data, error } = await supabase.rpc('receive_tanker_note', { p: payload });
  if (error) {
    if (error.code === 'P0001') throw new DispatchError(error.message, 400);
    if (error.code === '23505') throw new DispatchError('This DC number is already recorded', 409);
    throw new Error(error.message);
  }
  return String(data);
}

export interface BmcDispatchInput {
  tankerId: string | number;
  bmcId: string;
  dcNumber: string;
  adviceNo: string | null;
  routeName: string | null;
  driverName: string | null;
  driverPhone: string | null;
  tripDate: string;
  dispatchTimeText: string | null;
  outletSealNo: string;
  milkType: string | null;
  loadings: ReceiptNoteInput['lines'][number]['loadings'];
  userId?: string | null;
  clientRequestId?: string | null;
}

/** A BMC's own despatch note: starts the tanker's trip (on the way) or adds the BMC's line to it. */
export async function bmcDispatchNote(input: BmcDispatchInput): Promise<string> {
  const payload = {
    tanker_id: input.tankerId,
    bmc_id: input.bmcId,
    dc_number: input.dcNumber,
    advice_no: input.adviceNo,
    route_name: input.routeName,
    driver_name: input.driverName,
    driver_phone: input.driverPhone,
    trip_date: input.tripDate,
    dispatch_time_text: input.dispatchTimeText,
    dispatch_at: istTimestamp(input.tripDate, input.dispatchTimeText),
    shift: shiftFromTime(input.dispatchTimeText),
    outlet_seal_no: input.outletSealNo,
    milk_type: input.milkType ? milkTypeToCode(input.milkType) : null,
    loadings: input.loadings.map((x) => ({ ...x })),
    created_by: input.userId ?? null,
    client_request_id: input.clientRequestId ?? null,
  };
  const { data, error } = await supabase.rpc('bmc_dispatch_note', { p: payload });
  if (error) {
    if (error.code === 'P0001') throw new DispatchError(error.message, 400);
    if (error.code === '23505') throw new DispatchError('This DC number is already recorded', 409);
    throw new Error(error.message);
  }
  return String(data);
}

export interface StageWrite {
  tripId: string;
  stageKey: TankerStageKey | string;
  team: PlantTeam;
  status: 'done' | 'rejected' | 'skipped';
  data: Record<string, unknown>;
  userId?: string | null;
  userName?: string | null;
  doneAt?: string;
}

export async function recordStage(w: StageWrite): Promise<StageRow> {
  const { data, error } = await supabase
    .from('trip_stages')
    .insert({
      trip_id: w.tripId,
      stage_key: w.stageKey,
      team: w.team,
      status: w.status,
      data: w.data,
      done_by: w.userId ?? null,
      done_by_name: w.userName ?? null,
      done_at: w.doneAt ?? new Date().toISOString(),
    })
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new DispatchError(`Stage ${w.stageKey} has already been completed for this tanker`, 400);
    throw new Error(error.message);
  }
  return data as StageRow;
}

/** Edit the stored form data of a stage record (admin correction). */
export async function updateStageData(
  tripId: string,
  stageKey: TankerStageKey,
  patch: { data: Record<string, unknown>; status?: 'done' | 'rejected' | 'skipped'; doneAt?: string },
  dairyUnitId: string,
): Promise<StageRow | null> {
  if (!(await tripInUnit(tripId, dairyUnitId))) return null;
  const { data: rows, error } = await supabase
    .from('trip_stages')
    .select('*')
    .eq('trip_id', tripId)
    .eq('stage_key', stageKey)
    .order('done_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const target = rows?.[0];
  if (!target) return null;
  const { data, error: upErr } = await supabase
    .from('trip_stages')
    .update({ data: patch.data, ...(patch.status ? { status: patch.status } : {}), ...(patch.doneAt ? { done_at: patch.doneAt } : {}) })
    .eq('id', target.id)
    .select('*')
    .single();
  if (upErr) throw new Error(upErr.message);
  return data as StageRow;
}

/** True when the trip exists and belongs to this dairy unit — every write below re-checks it. */
export async function tripInUnit(tripId: string, dairyUnitId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('tanker_trips')
    .select('id')
    .eq('id', tripId)
    .eq('dairy_unit_id', dairyUnitId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return !!data;
}

const TRIP_COLUMNS = new Set([
  'status', 'driver_name', 'driver_phone', 'gross_weight_kg', 'tare_weight_kg', 'net_weight_kg',
  'received_litres', 'received_fat_pct', 'received_snf_pct', 'qc_status', 'cip_status',
  'entered_at', 'exited_at', 'gate_pass', 'gate_pass_no',
]);

export async function updateTrip(tripId: string, fields: Record<string, unknown>, dairyUnitId: string): Promise<void> {
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (TRIP_COLUMNS.has(k)) patch[k] = v;
  }
  if (Object.keys(patch).length === 0) return;
  const { error } = await supabase.from('tanker_trips').update(patch).eq('id', tripId).eq('dairy_unit_id', dairyUnitId);
  if (error) {
    if (error.code === '42703' || error.message.includes('column') || error.message.includes('does not exist')) {
      const safePatch = { ...patch };
      delete safePatch.gate_pass;
      delete safePatch.gate_pass_no;
      if (Object.keys(safePatch).length > 0) {
        const { error: retryErr } = await supabase.from('tanker_trips').update(safePatch).eq('id', tripId).eq('dairy_unit_id', dairyUnitId);
        if (retryErr) throw new Error(retryErr.message);
      }
      return;
    }
    throw new Error(error.message);
  }
}

/** Thrown when a correction cannot be applied as asked (shown to the admin as a 400). */
export class CorrectionError extends Error {}

/**
 * Corrections to what the BMCs loaded: the outlet seal (all loading rows), the dispatch time (the first
 * loading row, the one the forms show) and the DC number (loading and acknowledgement rows).
 */
export async function correctTripLoadings(
  tripId: string,
  dairyUnitId: string,
  tripDate: string,
  patch: { outlet_seal_no?: string; dispatch_time_text?: string; dcNumber?: string },
): Promise<void> {
  if (patch.outlet_seal_no == null && patch.dispatch_time_text == null && patch.dcNumber == null) return;
  if (!(await tripInUnit(tripId, dairyUnitId))) throw new CorrectionError('Tanker trip not found');
  const { data, error } = await supabase.from('trip_loadings').select('id, dc_number, dispatch_at').eq('trip_id', tripId).order('dispatch_at').order('id');
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  if (rows.length === 0) return;
  const dcs = [...new Set(rows.map((r) => String(r.dc_number ?? '').trim()).filter(Boolean))];
  if (patch.dcNumber != null && dcs.length > 1) {
    throw new CorrectionError('This tanker carries several DC numbers (one per BMC dispatch), so one DC number cannot be typed over them all. Correct the DC number from the BMC dispatch.');
  }
  if (patch.outlet_seal_no != null || patch.dcNumber != null) {
    const set: Record<string, unknown> = {};
    if (patch.outlet_seal_no != null) set.outlet_seal_no = patch.outlet_seal_no;
    if (patch.dcNumber != null) set.dc_number = patch.dcNumber;
    const { error: e } = await supabase.from('trip_loadings').update(set).eq('trip_id', tripId);
    if (e) throw new Error(e.message);
  }
  if (patch.dcNumber != null && dcs[0]) {
    const { error: e } = await supabase.from('trip_acknowledgements').update({ dc_number: patch.dcNumber }).eq('trip_id', tripId).eq('dc_number', dcs[0]);
    if (e) throw new Error(e.message);
  }
  if (patch.dispatch_time_text != null) {
    const { error: e } = await supabase.from('trip_loadings')
      .update({ dispatch_time_text: patch.dispatch_time_text, dispatch_at: istTimestamp(tripDate, patch.dispatch_time_text) })
      .eq('id', rows[0].id);
    if (e) throw new Error(e.message);
  }
}

export interface DispatchEdit {
  key: string; qty: number; fat: number; snf: number; temp: number | null;
  /** Only the fields that were typed are changed. */
  cob?: 'Negative' | 'Positive' | null;
  manhole_seal?: string | null;
  valve_seal?: string | null;
  /** The BMC's advice number on the note: applies to every cell that BMC loaded on this DC. */
  advice_no?: string | null;
  /** The loading row ids (trip_loadings.id) this row stands for. Used first; `key` is only the fallback. */
  loading_ids?: string[];
}

/**
 * Corrections to what each BMC loaded into each cell (litres, fat, SNF, temperature). `key` is the
 * compartment key `cell|bmc|dc`. When a BMC loaded a cell in several goes, the new total is shared out
 * in proportion to the earlier loads and the fat / SNF apply to all of them.
 */
export async function correctDispatchQuality(tripId: string, dairyUnitId: string, edits: DispatchEdit[]): Promise<void> {
  if (edits.length === 0) return;
  if (!(await tripInUnit(tripId, dairyUnitId))) throw new CorrectionError('Tanker trip not found');
  const { data, error } = await supabase.from('trip_loadings').select('id, bmc_id, dc_number, cell_key, quantity_litres').eq('trip_id', tripId).order('id');
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  for (const e of edits) {
    const wanted = new Set((e.loading_ids ?? []).map(String));
    let group = wanted.size > 0 ? rows.filter((r) => wanted.has(String(r.id))) : [];
    if (group.length === 0) group = rows.filter((r) => `${r.cell_key}|${r.bmc_id}|${r.dc_number}` === e.key);
    if (group.length === 0) {
      // The DC number may have been changed in this same save (it is applied to the loading rows first): match on cell and BMC
      const [cell, bmc] = e.key.split('|');
      const byCellBmc = rows.filter((r) => `${r.cell_key}` === cell && String(r.bmc_id) === bmc);
      if (byCellBmc.length > 0 && new Set(byCellBmc.map((r) => String(r.dc_number))).size === 1) group = byCellBmc;
    }
    if (group.length === 0) throw new CorrectionError('A dispatch row no longer matches this tanker. Close the form and open it again.');
    const old = group.reduce((s, r) => s + Number(r.quantity_litres), 0);
    let left = round2(e.qty);
    for (const [i, r] of group.entries()) {
      const last = i === group.length - 1;
      const share = last ? left : round2(old > 0 ? (e.qty * Number(r.quantity_litres)) / old : e.qty / group.length);
      left = round2(left - share);
      const { error: upErr } = await supabase.from('trip_loadings')
        .update({
          quantity_litres: share, fat_pct: e.fat, snf_pct: e.snf,
          ...(e.temp != null ? { temperature: e.temp } : {}),
          ...(e.cob !== undefined ? { cob: e.cob } : {}),
          ...(e.manhole_seal !== undefined ? { cell_seal_no: e.manhole_seal } : {}),
          ...(e.valve_seal !== undefined ? { valve_seal_no: e.valve_seal } : {}),
        })
        .eq('id', r.id);
      if (upErr) throw new Error(upErr.message);
    }
    if (e.advice_no !== undefined) {
      const { error: adErr } = await supabase.from('trip_loadings').update({ advice_no: e.advice_no })
        .eq('trip_id', tripId).eq('bmc_id', group[0].bmc_id).eq('dc_number', group[0].dc_number);
      if (adErr) throw new Error(adErr.message);
    }
  }
  const { data: all, error: sumErr } = await supabase.from('trip_loadings').select('quantity_litres').eq('trip_id', tripId);
  if (sumErr) throw new Error(sumErr.message);
  const total = round2((all ?? []).reduce((s, r) => s + Number(r.quantity_litres), 0));
  const { error: tErr } = await supabase.from('tanker_trips').update({ loaded_litres: total }).eq('id', tripId).eq('dairy_unit_id', dairyUnitId);
  if (tErr) throw new Error(tErr.message);
}

/**
 * Appends additional BMC loading lines to an existing tanker trip (used when the operator
 * needs to add remaining BMCs from the Completed / Modify Data screen).
 */
export async function addTripLoadings(
  tripId: string,
  dairyUnitId: string,
  lines: ReceiptNoteInput['lines'],
  userId?: string | null,
): Promise<{ totalLitres: number; addedLitres: number; addedBmcIds: string[] }> {
  const { data: trip, error: tripErr } = await supabase
    .from('tanker_trips')
    .select('id, dairy_unit_id, capacity_litres, cells, status')
    .eq('id', tripId)
    .eq('dairy_unit_id', dairyUnitId)
    .maybeSingle();
  if (tripErr) throw new Error(tripErr.message);
  if (!trip) throw new CorrectionError('Tanker trip not found');
  if (trip.status === 'exited' || trip.status === 'cancelled') {
    throw new CorrectionError('Cannot add BMCs to a completed or cancelled trip');
  }

  const { data: existing, error: exErr } = await supabase
    .from('trip_loadings')
    .select('bmc_id, dc_number, outlet_seal_no, shift, milk_type, dispatch_time_text, dispatch_at, quantity_litres')
    .eq('trip_id', tripId)
    .order('id');
  if (exErr) throw new Error(exErr.message);
  const existingRows = existing ?? [];

  const existingBmcIds = new Set(existingRows.map((r) => String(r.bmc_id)));
  for (const l of lines) {
    if (existingBmcIds.has(String(l.bmc_id))) {
      throw new CorrectionError('One of the selected BMCs is already recorded on this tanker');
    }
  }

  const bmcIds = lines.map((l) => l.bmc_id);
  const { data: bmcRows, error: bmcErr } = await supabase
    .from('bmcs')
    .select('id, dairy_unit_id')
    .in('id', bmcIds);
  if (bmcErr) throw new Error(bmcErr.message);
  const validBmcs = new Set((bmcRows ?? []).filter((b) => String(b.dairy_unit_id) === String(dairyUnitId)).map((b) => String(b.id)));
  for (const l of lines) {
    if (!validBmcs.has(String(l.bmc_id))) {
      throw new CorrectionError('A selected BMC does not belong to this dairy unit');
    }
  }

  const existingSum = existingRows.reduce((s, r) => s + Number(r.quantity_litres || 0), 0);
  const addedSum = lines.reduce((s, l) => s + l.loadings.reduce((a, c) => a + Number(c.quantity_litres || 0), 0), 0);
  const cap = Number(trip.capacity_litres || 0);
  if (cap > 0 && round2(existingSum + addedSum) > cap) {
    throw new CorrectionError(`Total milk (${round2(existingSum + addedSum)} L) exceeds the tanker capacity of ${cap} L`);
  }

  const sample = existingRows[0];
  const currentCells: Array<{ cell_key: string; capacity_litres?: number }> = Array.isArray(trip.cells) ? [...trip.cells] : [];
  const toInsert: Record<string, unknown>[] = [];
  for (const l of lines) {
    for (const c of l.loadings) {
      if (!currentCells.some((x) => x.cell_key === c.cell_key)) {
        throw new CorrectionError(`This tanker has ${currentCells.length} cell(s) (${currentCells.map((x) => x.cell_key).join(', ')}); ${c.cell_key} cannot be used.`);
      }
      toInsert.push({
        trip_id: tripId,
        bmc_id: l.bmc_id,
        cell_key: c.cell_key,
        dc_number: sample?.dc_number ?? null,
        advice_no: l.advice_no ?? null,
        outlet_seal_no: sample?.outlet_seal_no ?? null,
        cell_seal_no: c.manhole_seal_no ?? null,
        valve_seal_no: c.valve_seal_no ?? null,
        shift: sample?.shift ?? null,
        milk_type: sample?.milk_type ?? 'RCM',
        quantity_litres: c.quantity_litres,
        fat_pct: c.fat_pct,
        snf_pct: c.snf_pct,
        temperature: c.temperature,
        cob: c.cob,
        dispatch_time_text: sample?.dispatch_time_text ?? null,
        dispatch_at: sample?.dispatch_at ?? null,
        created_by: userId ?? null,
      });
    }
  }

  if (toInsert.length > 0) {
    const { error: insErr } = await supabase.from('trip_loadings').insert(toInsert);
    if (insErr) throw new Error(insErr.message);
  }

  const totalLitres = round2(existingSum + addedSum);
  const { error: upErr } = await supabase
    .from('tanker_trips')
    .update({ loaded_litres: totalLitres, cells: currentCells })
    .eq('id', tripId)
    .eq('dairy_unit_id', dairyUnitId);
  if (upErr) throw new Error(upErr.message);

  return { totalLitres, addedLitres: round2(addedSum), addedBmcIds: bmcIds };
}

/** Admin removes a whole trip; a BMC removes only its own loadings while the trip is still loading. */
export async function deleteTrip(
  dairyUnitId: string,
  tripKey: string,
  bmcId?: string | null,
): Promise<'deleted' | 'not_found' | 'locked'> {
  const key = idLookup(tripKey);
  if (!key) return 'not_found';
  const { data: trip } = await supabase
    .from('tanker_trips')
    .select('id, status')
    .eq('dairy_unit_id', dairyUnitId)
    .eq(key.column, key.value)
    .maybeSingle();
  if (!trip) return 'not_found';

  if (!bmcId) {
    const { error } = await supabase.from('tanker_trips').delete().eq('id', trip.id).eq('dairy_unit_id', dairyUnitId);
    if (error) throw new Error(error.message);
    return 'deleted';
  }

  if (trip.status !== 'on_the_way') return 'locked';
  const { error: delErr, count } = await supabase
    .from('trip_loadings')
    .delete({ count: 'exact' })
    .eq('trip_id', trip.id)
    .eq('bmc_id', bmcId);
  if (delErr) throw new Error(delErr.message);
  if (!count) return 'not_found';

  const { data: left, error: leftErr } = await supabase.from('trip_loadings').select('quantity_litres').eq('trip_id', trip.id);
  if (leftErr) throw new Error(leftErr.message);
  if (!left || left.length === 0) {
    const { error: tripDelErr } = await supabase.from('tanker_trips').delete().eq('id', trip.id).eq('dairy_unit_id', dairyUnitId);
    if (tripDelErr) throw new Error(tripDelErr.message);
  } else {
    const total = round2(left.reduce((s, r) => s + Number(r.quantity_litres), 0));
    const { error: totalErr } = await supabase.from('tanker_trips').update({ loaded_litres: total }).eq('id', trip.id).eq('dairy_unit_id', dairyUnitId);
    if (totalErr) throw new Error(totalErr.message);
  }
  return 'deleted';
}

// ---------------------------------------------------------------------------
// Tanker availability for the BMC dispatch screen
// ---------------------------------------------------------------------------

const AT_PLANT_STATUSES = new Set([
  'vehicle_entered', 'gross_done', 'qc_done', 'qc_rejected', 'unloaded', 'tare_done', 'cip_done', 'cip_unsatisfied',
]);

/** Capacity, filled litres and availability of one tanker given its open trip (if any). */
export function buildTankerAvailability(tanker: TankerRecord, openTrip: LegacyTripRow | null) {
  const comps: Compartment[] = openTrip?.compartments ?? [];
  const cells = [...tanker.cells]
    .sort((a, b) => CELL_ORDER.indexOf(a.cell_key) - CELL_ORDER.indexOf(b.cell_key))
    .map((cell, idx, all) => {
      const inCell = comps.filter((c) => c.cell_key === cell.cell_key);
      const matched = inCell[inCell.length - 1];
      const filled = inCell.reduce((sum, c) => sum + (Number(c.quantity_litres) || 0), 0);
      const avail = Math.max(0, cell.capacity_litres - filled);
      return {
        cell_index: idx,
        cell_key: cell.cell_key,
        cell_name:
          cell.cell_key === 'BC' ? (all.length === 3 ? 'Rear Compartment (Comp 3)' : 'Rear Compartment (Comp 2)') : CELL_NAMES[cell.cell_key],
        capacity: cell.capacity_litres,
        filled_litres: filled,
        available_litres: avail,
        is_cell_full: avail <= 0,
        loaded_by_bmc_name: joinUnique(inCell.map((c) => c.bmc_name)),
        dc_number: joinUnique(inCell.map((c) => c.dc_number)),
        fat_pct: matched?.fat_pct ?? null,
        snf_pct: matched?.snf_pct ?? null,
        seal_number: matched?.seal_number ?? null,
        milk_type: matched?.milk_type ?? 'Raw Cow Milk',
        temperature: matched?.temperature != null ? String(matched.temperature) : '4.0',
      };
    });

  const totalCap = cells.reduce((s, c) => s + c.capacity, 0);
  const totalFilled = cells.reduce((s, c) => s + c.filled_litres, 0);
  const availTotal = Math.max(0, totalCap - totalFilled);
  const isAtPlant = Boolean(openTrip && AT_PLANT_STATUSES.has(String(openTrip.trip_status)));
  const isFull = availTotal <= 0;

  return {
    ...tanker,
    total_capacity: totalCap,
    filled_capacity: totalFilled,
    available_capacity: availTotal,
    is_full: isFull,
    is_at_plant: isAtPlant,
    // Loading stays open until the gate entry; a full tanker has nothing left to take
    is_available_for_dispatch: !isAtPlant && !isFull,
    has_active_trip: Boolean(openTrip),
    active_trip_id: openTrip ? String(openTrip.id) : null,
    active_driver_name: openTrip?.driver_name ?? null,
    active_driver_phone: openTrip?.driver_phone ?? null,
    active_dc_number: openTrip?.dc_number ?? null,
    cells,
  };
}

export async function listTankerAvailability(dairyUnitId: string, vehicleNumber?: string, forBmcId?: string | null) {
  const tankers = vehicleNumber
    ? [await findTanker(dairyUnitId, vehicleNumber)].filter((t): t is TankerRecord => t != null)
    : await listTankers(dairyUnitId);
  // A BMC only sees tankers whose route includes it (a tanker with no route is open to every BMC)
  const visible = forBmcId
    ? tankers.filter((t) => t.route_bmc_ids.length === 0 || t.route_bmc_ids.includes(String(forBmcId)))
    : tankers;
  if (visible.length === 0) return [];
  const { rows } = await fetchTrips({ dairyUnitId, openOnly: true });
  const byTanker = new Map(rows.map((r) => [String(r.tanker_id), r]));
  return visible.map((t) => buildTankerAvailability(t, byTanker.get(t.id) ?? null));
}

// ---------------------------------------------------------------------------
// BMC stock
// ---------------------------------------------------------------------------

export async function computeStock(dairyUnitId: string, bmcId?: string | null) {
  let q = supabase.from('v_bmc_stock').select('collected_litres, dispatched_litres').eq('dairy_unit_id', dairyUnitId);
  if (bmcId) q = q.eq('bmc_id', bmcId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const collected = (data ?? []).reduce((s, r) => s + Number(r.collected_litres ?? 0), 0);
  const dispatched = (data ?? []).reduce((s, r) => s + Number(r.dispatched_litres ?? 0), 0);
  const available = Math.max(0, round2(collected - dispatched));
  const quality = bmcId && available > 0 ? await availableQuality(bmcId, available) : { fat: null, snf: null };
  return {
    collected_net_qty: round2(collected),
    dispatched_qty: round2(dispatched),
    available_stock_qty: available,
    raw_balance_qty: round2(collected - dispatched),
    available_fat_pct: quality.fat,
    available_snf_pct: quality.snf,
  };
}

/**
 * Litre-weighted fat/SNF of the milk still at the BMC. Dispatch takes the oldest milk
 * first, so what is left is the most recent collections covering `available` litres.
 */
export async function availableQuality(bmcId: string, available: number): Promise<{ fat: number | null; snf: number | null }> {
  const { data, error } = await supabase
    .from('portal_milk_shifts')
    .select('litres, avg_fat, avg_snf')
    .eq('bmc_id', bmcId)
    .order('collection_date', { ascending: false })
    .order('shift', { ascending: true }) // 'E' sorts before 'M', so the latest shift (evening) comes first
    .limit(60);
  if (error) throw new Error(error.message);
  return weightedQuality((data ?? []).map((r) => ({ quantity_litres: r.litres, rejection_qty: 0, fat_pct: r.avg_fat, snf_pct: r.avg_snf })), available);
}

export function weightedQuality(
  entriesNewestFirst: { quantity_litres: unknown; rejection_qty: unknown; fat_pct: unknown; snf_pct: unknown }[],
  available: number,
): { fat: number | null; snf: number | null } {
  let left = available;
  let litres = 0;
  let fat = 0;
  let snf = 0;
  for (const e of entriesNewestFirst) {
    if (left <= 0) break;
    const net = Math.max(0, Number(e.quantity_litres ?? 0) - Number(e.rejection_qty ?? 0));
    const take = Math.min(net, left);
    if (take <= 0 || e.fat_pct == null || e.snf_pct == null) continue;
    litres += take;
    fat += take * Number(e.fat_pct);
    snf += take * Number(e.snf_pct);
    left -= take;
  }
  if (litres <= 0) return { fat: null, snf: null };
  return { fat: round2(fat / litres), snf: round2(snf / litres) };
}
