import { supabase } from '../supabase';
import { analyzerQualityForTrip } from './analyzerQuality';
import { dcKey } from './analyzerXml';
import { emptyCellTests } from './analyzerTests';
import { weightedQuality } from './stageCorrection';
import type { CellQuality } from './analyzerQuality';
import { asObject } from './json';
import type { Row } from './json';

/** Records the QC stage of a trip. The real one is the tanker stage handler; tests put their own. */
export type QcRecorder = (unit: string, tripId: number, payload: Record<string, unknown>) => Promise<{ ok: boolean; message: string }>;
let recorder: QcRecorder = async (unit, tripId, payload) => {
  const { recordStageAsSystem } = await import('../routes/tanker');
  return recordStageAsSystem(unit, tripId, 'qc_completed', payload, 'QC Analyzer (automatic)');
};
export const setQcRecorder = (r: QcRecorder) => { recorder = r; };

/** Changes the recorded QC of a trip. The real one is the admin's correction handler; tests put their own. */
export type QcUpdater = (unit: string, tripId: number, changes: Record<string, unknown>, reason: string) => Promise<{ ok: boolean; message: string }>;
let updater: QcUpdater = async (unit, tripId, changes, reason) => {
  const { correctStageAsSystem } = await import('../routes/tanker');
  return correctStageAsSystem(unit, tripId, 'qc_completed', changes, reason, 'QC Analyzer (automatic)');
};
export const setQcUpdater = (u: QcUpdater) => { updater = u; };

/** A sample that has just arrived (or changed), as opposed to one only read again. */
export interface NewSample { sample_number: string; analysed_at: string | null; cell: string }

const num = (v: unknown) => Number(v) || 0;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A newer test of a cell after QC is recorded (by the analyzer or by the lab, whatever stage the trip has reached):
 * that cell's fat, SNF, acidity and tests are replaced and the trip's figures follow. Other cells are not touched and
 * the accept / reject decision stays as it was.
 */
async function updateRecordedQc(unit: string, tripId: number, data: unknown, sample: NewSample): Promise<string | null> {
  const { cells } = await analyzerQualityForTrip(unit, tripId);
  const latest = cells.filter((c) => c.cell === sample.cell).sort((a, b) => String(b.analysed_at ?? '').localeCompare(String(a.analysed_at ?? '')))[0];
  // only when the sample that just arrived is the newest one of its cell (an older file sent late changes nothing)
  if (!latest || latest.sample_number !== sample.sample_number || Date.parse(latest.analysed_at ?? '') !== Date.parse(sample.analysed_at ?? '')) return null;
  if (!(num(latest.fat_pct) > 0 && num(latest.snf_pct) > 0)) return null;

  const old = asObject(data);
  const rows = (Array.isArray(old.received_quality) ? old.received_quality : []).map(asObject);
  if (!rows.some((r) => r.cell === sample.cell)) return null;
  const next = rows.map((r) => (r.cell !== sample.cell ? r : { ...r, fat: String(r2(num(latest.fat_pct))), snf: String(r2(num(latest.snf_pct))), acidity: latest.acidity_pct != null ? String(r2(num(latest.acidity_pct))) : r.acidity, analyzerSample: latest.sample_number }));
  const tests = asObject(old.test_categories);
  const testsByCell = { ...tests, [sample.cell]: { ...asObject(tests[sample.cell]), ...latest.tests } };
  const avg = weightedQuality(next);
  const readings = { ...asObject(old.analyzer_readings), [sample.cell]: { sample_number: latest.sample_number, analysed_at: latest.analysed_at, readings: latest.readings } };
  const reason = `Newer test in the QC analyzer: sample ${latest.sample_number}`;
  const out = await updater(unit, tripId, {
    received_quality: next, analyzer_readings: readings, test_categories: testsByCell, freshness_test: testsByCell, snf_adulteration_test: testsByCell, special_test: testsByCell, fat_adulteration_test: testsByCell,
    ...(avg ? { received_fat_pct: avg.fat, received_snf_pct: avg.snf } : {}),
  }, reason);
  if (!out.ok) return `QC could not be updated for trip ${tripId}: ${out.message}`;
  return `QC updated for trip ${tripId} (${sample.cell === 'BC' ? 'RC' : sample.cell} fat ${r2(num(latest.fat_pct))} SNF ${r2(num(latest.snf_pct))})${latest.rejected ? '. This sample is marked rejected: the QC decision was not changed' : ''}`;
}

/**
 * Completes QC as accepted, from the analyzer, once the trip is weighed and EVERY cell it carries has a reading
 * (fat and SNF above zero). A machine flag does not stop it. A sample marked rejected in ResultsPlus (IsRejected) rejects the trip
 * instead. A trip whose QC is already
 * recorded (by the lab, or earlier) is only updated by a newer test (see above). Returns what happened, or null when the trip is not ready yet.
 */
export async function autoCompleteQcForTrip(unit: string, tripId: number, sample?: NewSample): Promise<string | null> {
  const { data: trip, error } = await supabase.from('tanker_trips').select('id, status').eq('id', tripId).eq('dairy_unit_id', unit).maybeSingle();
  if (error) throw error;
  if (!trip || String((trip as Row).status) === 'cancelled') return null;
  const { data: stages, error: sErr } = await supabase.from('trip_stages').select('stage_key, status, data').eq('trip_id', tripId);
  if (sErr) throw sErr;
  const has = (k: string, only?: string) => ((stages ?? []) as Row[]).some((s) => s.stage_key === k && (!only || s.status === only));
  const qc = ((stages ?? []) as Row[]).find((s) => s.stage_key === 'qc_completed');
  if (qc) return sample ? updateRecordedQc(unit, tripId, qc.data, sample) : null;
  if (['exited', 'qc_rejected'].includes(String((trip as Row).status)) || !has('gross_weight', 'done')) return null;
  const seal = String(((stages ?? []) as Row[]).map((st) => (st.data as Row | null)?.seal_number ?? (st.data as Row | null)?.outlet_seal_no).find((v) => v) ?? '');

  const { data: loads, error: lErr } = await supabase.from('trip_loadings').select('cell_key, quantity_litres').eq('trip_id', tripId);
  if (lErr) throw lErr;
  const litres = new Map<string, number>();
  for (const l of (loads ?? []) as Row[]) litres.set(String(l.cell_key), (litres.get(String(l.cell_key)) ?? 0) + num(l.quantity_litres));
  if (litres.size === 0) return null;

  const { cells } = await analyzerQualityForTrip(unit, tripId);
  const order = ['FC', 'MC', 'BC'];
  const used = [...litres.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const newest = new Map<string, CellQuality>(); // the latest sample of each cell, whatever it says
  for (const c of cells) { const old = newest.get(c.cell); if (!old || String(c.analysed_at ?? '') > String(old.analysed_at ?? '')) newest.set(c.cell, c); }
  const rowOf = (cell: string, m: CellQuality) => ({ cell, purpose: 'Purchase', cps: 'Chilled', fat: m.fat_pct != null ? String(r2(num(m.fat_pct))) : '', snf: m.snf_pct != null ? String(r2(num(m.snf_pct))) : '', clr: '', acidity: m.acidity_pct != null ? String(r2(num(m.acidity_pct))) : '', temp: '', seal, mbrt: '', sampleDate: '', sampleTime: '', spGr: '', cob: 'Negative', milkType: 'MIXED MILK', cellRejected: false, qty: String(litres.get(cell) ?? ''), analyzerSample: m.sample_number });

  // marked rejected in ResultsPlus (<IsRejected>true): the lab's call, recorded as a rejection with the sample as the reason
  const rejected = used.filter((c) => newest.get(c)?.rejected);
  if (rejected.length > 0) {
    const names = rejected.map((c) => (newest.get(c) as CellQuality).sample_number);
    const reason = `Rejected in the QC analyzer (ResultsPlus): sample ${names.join(', ')}`;
    const out = await recorder(unit, tripId, { qc_status: 'rejected', accepted: false, rejection_reason: reason, received_quality: used.filter((c) => newest.has(c)).map((c) => rowOf(c, newest.get(c) as CellQuality)), remarks: `${reason}. Recorded automatically.`, dc_number: [...new Set(used.map((c) => newest.get(c)?.dc_number).filter(Boolean))].join(', '), auto_from_analyzer: true });
    return out.ok ? `QC rejected automatically for trip ${tripId} (${reason})` : `QC could not be rejected automatically for trip ${tripId}: ${out.message}`;
  }

  const pick = new Map<string, CellQuality>();
  for (const c of cells) { // the latest usable reading of each cell
    if (!(num(c.fat_pct) > 0 && num(c.snf_pct) > 0)) continue;
    const old = pick.get(c.cell);
    if (!old || String(c.analysed_at ?? '') > String(old.analysed_at ?? '')) pick.set(c.cell, c);
  }
  if (used.some((cell) => !pick.has(cell))) return null; // a cell has no reading yet: wait

  const rows = used.map((cell) => rowOf(cell, pick.get(cell) as CellQuality));
  const totalQty = used.reduce((s, c) => s + (litres.get(c) ?? 0), 0);
  const avg = (key: 'fat_pct' | 'snf_pct') => (totalQty > 0 ? used.reduce((s, c) => s + num((pick.get(c) as CellQuality)[key]) * (litres.get(c) ?? 0), 0) / totalQty : num((pick.get(used[0]) as CellQuality)[key]));
  const flagged = used.flatMap((c) => (pick.get(c) as CellQuality).flagged.map((f) => `${(pick.get(c) as CellQuality).sample_number} ${f}`));
  const remarks = `Recorded automatically from the QC analyzer (${rows.map((r) => r.analyzerSample).join(', ')}).${flagged.length ? ` Machine flags: ${flagged.join('; ')}.` : ''}`;
  const dcs = [...new Set(used.map((c) => (pick.get(c) as CellQuality).dc_number))];
  // every test field of each cell: empty, then what the analyzer measured (the numbers as shown, also 0)
  const chemist = 'QC Analyzer (automatic)';
  const testsByCell = Object.fromEntries(used.map((c) => [c, { ...emptyCellTests(chemist), ...(pick.get(c) as CellQuality).tests }]));
  const out = await recorder(unit, tripId, {
    qc_status: 'accepted', accepted: true, received_fat_pct: r2(avg('fat_pct')), received_snf_pct: r2(avg('snf_pct')),
    received_quality: rows, test_categories: testsByCell, freshness_test: testsByCell, snf_adulteration_test: testsByCell, special_test: testsByCell, fat_adulteration_test: testsByCell,
    test_types: Object.fromEntries(used.map((c) => [c, 'ALL'])), tests_completed: used.map((c) => `${c}: ALL`).join(', '),
    // everything the file holds, kept with the QC entry (the raw file is deleted once the tanker has left)
    analyzer_readings: Object.fromEntries(used.map((c) => { const q = pick.get(c) as CellQuality; return [c, { sample_number: q.sample_number, analysed_at: q.analysed_at, readings: q.readings }]; })),
    remarks, dc_number: dcs.join(', '), auto_from_analyzer: true,
  });
  return out.ok ? `QC completed automatically for trip ${tripId} (${rows.map((r) => `${r.cell === 'BC' ? 'RC' : r.cell} fat ${r.fat} SNF ${r.snf}`).join(', ')})` : `QC could not be completed automatically for trip ${tripId}: ${out.message}`;
}

/** A tanker sample arrived: every open trip that carries this DC may now be ready for QC. */
export async function autoCompleteQcForDc(unit: string, dcNumber: string, key: string, sample?: NewSample): Promise<string[]> {
  const { data, error } = await supabase.from('trip_loadings').select('trip_id, dc_number').in('dc_number', [...new Set([dcNumber, key])]);
  if (error) throw error;
  const ids = [...new Set(((data ?? []) as Row[]).filter((l) => dcKey(String(l.dc_number)) === key).map((l) => Number(l.trip_id)))];
  const notes: string[] = [];
  for (const id of ids) { const n = await autoCompleteQcForTrip(unit, id, sample); if (n) notes.push(n); }
  return notes;
}
