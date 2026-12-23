import { supabase } from '../supabase';
import { dcKey } from './analyzerXml';
import { MfgError } from './mfgStore';
import type { Row } from './json';
import { testsFromValues } from './analyzerTests';
import type { AnalyzerValue } from './analyzerXml';

/** One value of the analyzer file as it is shown (every parameter the file holds, with the machine's flag). */
export interface Reading { name: string; unit: string; shown: string; warning: string }
/** All the parameters of a sample that have a value. */
export const readingsOf = (values: Array<Pick<AnalyzerValue, 'name' | 'unit' | 'shown' | 'warning'>>): Reading[] =>
  values.filter((v) => String(v.shown ?? '').trim() !== '').map((v) => ({ name: v.name, unit: v.unit ?? '', shown: String(v.shown), warning: v.warning ?? '' }));

export interface CellQuality { cell: string; dc_number: string; sample_number: string; analysed_at: string | null; fat_pct: number | null; snf_pct: number | null; acidity_pct: number | null; protein_pct: number | null; density: number | null; flagged: string[]; rejected: boolean; tests: Record<string, string>; readings: Reading[] }

/** The DC numbers a trip carries (one per BMC loading). */
async function tripDcs(unit: string, tripId: number): Promise<string[]> {
  const { data: trip, error: tErr } = await supabase.from('tanker_trips').select('id').eq('id', tripId).eq('dairy_unit_id', unit).maybeSingle();
  if (tErr) throw tErr;
  if (!trip) throw new MfgError('Trip not found.', 404);
  const { data, error } = await supabase.from('trip_loadings').select('dc_number').eq('trip_id', tripId);
  if (error) throw error;
  return [...new Set(((data ?? []) as Row[]).map((r) => String(r.dc_number ?? '').trim()).filter(Boolean))];
}

/**
 * The newest analyzer reading for each cell of a trip: samples named "<DC>-<cell>" whose DC is one of the trip's DCs.
 * Ignored and control samples are skipped. A sample marked rejected in ResultsPlus is returned with `rejected: true`; a value the machine
 * flagged is returned with its flag; `tests` are the QC form's test fields as the file shows them.
 */
export async function analyzerQualityForTrip(unit: string, tripId: number): Promise<{ dcs: string[]; cells: CellQuality[] }> {
  const dcs = await tripDcs(unit, tripId);
  const keys = [...new Set(dcs.map(dcKey).filter(Boolean))];
  if (keys.length === 0) return { dcs, cells: [] };
  const { data, error } = await supabase.from('qc_analyzer_results')
    .select('sample_number, dc_number, dc_key, cell, analysed_at, is_rejected, fat_pct, snf_pct, acidity_pct, protein_pct, density, results')
    .eq('dairy_unit_id', unit).in('dc_key', keys).eq('is_ignored', false).eq('is_control', false)
    .order('analysed_at', { ascending: false }).limit(200);
  if (error) throw error;
  const seen = new Set<string>();
  const cells: CellQuality[] = [];
  for (const r of (data ?? []) as Row[]) {
    const id = `${String(r.dc_key)}|${String(r.cell)}`;
    if (seen.has(id)) continue; // newest first: the first one of a DC + cell is the latest
    seen.add(id);
    const values = Array.isArray(r.results) ? (r.results as AnalyzerValue[]) : [];
    const flagged = values.filter((v) => v.warning && ['Fat', 'Solid non fat', 'Acidity'].includes(v.name)).map((v) => `${v.name}: ${v.warning}`);
    cells.push({ cell: String(r.cell), dc_number: String(r.dc_number), sample_number: String(r.sample_number), analysed_at: (r.analysed_at as string | null) ?? null, fat_pct: r.fat_pct as number | null, snf_pct: r.snf_pct as number | null, acidity_pct: r.acidity_pct as number | null, protein_pct: r.protein_pct as number | null, density: r.density as number | null, flagged, rejected: r.is_rejected === true, tests: testsFromValues(values), readings: readingsOf(values) });
  }
  return { dcs, cells };
}

/** For the sample list: which trip each tanker sample belongs to (by DC), so the admin sees what is still unmatched. */
export async function matchTrips(unit: string, rows: Row[]): Promise<void> {
  const raw = [...new Set(rows.flatMap((r) => [r.dc_number, r.dc_key]).filter((k): k is string => typeof k === 'string' && k !== ''))];
  if (raw.length === 0) return;
  const { data, error } = await supabase.from('trip_loadings').select('trip_id, dc_number').in('dc_number', raw);
  if (error) throw error;
  const loads = (data ?? []) as Row[];
  const tripIds = [...new Set(loads.map((l) => Number(l.trip_id)))];
  const { data: trips, error: tErr } = tripIds.length ? await supabase.from('tanker_trips').select('id, tankers(vehicle_number)').eq('dairy_unit_id', unit).in('id', tripIds) : { data: [], error: null };
  if (tErr) throw tErr;
  const vehicleOf = new Map<number, string>();
  for (const t of (trips ?? []) as unknown as Array<{ id: number | string; tankers: { vehicle_number: string | null } | Array<{ vehicle_number: string | null }> | null }>) {
    const tk = Array.isArray(t.tankers) ? t.tankers[0] : t.tankers;
    vehicleOf.set(Number(t.id), String(tk?.vehicle_number ?? ''));
  }
  const byKey = new Map<string, number>();
  for (const l of loads) { const id = Number(l.trip_id); if (vehicleOf.has(id)) byKey.set(dcKey(String(l.dc_number)), id); }
  for (const r of rows) {
    const id = r.dc_key ? byKey.get(String(r.dc_key)) : undefined;
    r.trip_id = id ?? null; r.vehicle_number = id !== undefined ? vehicleOf.get(id) ?? null : null;
  }
}
