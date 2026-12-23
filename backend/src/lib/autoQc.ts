import { supabase } from '../supabase';
import { analyzerQualityForTrip } from './analyzerQuality';
import { dcKey } from './analyzerXml';
import type { CellQuality } from './analyzerQuality';
import type { Row } from './json';

/** Records the QC stage of a trip. The real one is the tanker stage handler; tests put their own. */
export type QcRecorder = (unit: string, tripId: number, payload: Record<string, unknown>) => Promise<{ ok: boolean; message: string }>;
let recorder: QcRecorder = async (unit, tripId, payload) => {
  const { recordStageAsSystem } = await import('../routes/tanker');
  return recordStageAsSystem(unit, tripId, 'qc_completed', payload, 'QC Analyzer (automatic)');
};
export const setQcRecorder = (r: QcRecorder) => { recorder = r; };

const num = (v: unknown) => Number(v) || 0;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Completes QC as accepted, from the analyzer, once the trip is weighed and EVERY cell it carries has a reading
 * (fat and SNF above zero). A machine flag does not stop it; a rejection is never automatic. A trip whose QC is already
 * recorded (by the lab, or earlier) is left alone. Returns what happened, or null when the trip is not ready yet.
 */
export async function autoCompleteQcForTrip(unit: string, tripId: number): Promise<string | null> {
  const { data: trip, error } = await supabase.from('tanker_trips').select('id, status').eq('id', tripId).eq('dairy_unit_id', unit).maybeSingle();
  if (error) throw error;
  if (!trip || ['cancelled', 'exited', 'qc_rejected'].includes(String((trip as Row).status))) return null;
  const { data: stages, error: sErr } = await supabase.from('trip_stages').select('stage_key, status, data').eq('trip_id', tripId);
  if (sErr) throw sErr;
  const has = (k: string, only?: string) => ((stages ?? []) as Row[]).some((s) => s.stage_key === k && (!only || s.status === only));
  if (has('qc_completed') || !has('gross_weight', 'done')) return null;
  const seal = String(((stages ?? []) as Row[]).map((st) => (st.data as Row | null)?.seal_number ?? (st.data as Row | null)?.outlet_seal_no).find((v) => v) ?? '');

  const { data: loads, error: lErr } = await supabase.from('trip_loadings').select('cell_key, quantity_litres').eq('trip_id', tripId);
  if (lErr) throw lErr;
  const litres = new Map<string, number>();
  for (const l of (loads ?? []) as Row[]) litres.set(String(l.cell_key), (litres.get(String(l.cell_key)) ?? 0) + num(l.quantity_litres));
  if (litres.size === 0) return null;

  const { cells } = await analyzerQualityForTrip(unit, tripId);
  const pick = new Map<string, CellQuality>();
  for (const c of cells) { // newest first overall is not guaranteed across DCs: keep the latest reading of each cell
    if (!(num(c.fat_pct) > 0 && num(c.snf_pct) > 0)) continue;
    const old = pick.get(c.cell);
    if (!old || String(c.analysed_at ?? '') > String(old.analysed_at ?? '')) pick.set(c.cell, c);
  }
  if ([...litres.keys()].some((cell) => !pick.has(cell))) return null; // a cell has no reading yet: wait

  const order = ['FC', 'MC', 'BC'];
  const used = [...litres.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const rows = used.map((cell) => {
    const m = pick.get(cell) as CellQuality;
    return { cell, purpose: 'Purchase', cps: 'Chilled', fat: String(r2(num(m.fat_pct))), snf: String(r2(num(m.snf_pct))), clr: '', acidity: m.acidity_pct != null ? String(r2(num(m.acidity_pct))) : '', temp: '4.0', seal, mbrt: '', sampleDate: '', sampleTime: '', spGr: '', cob: 'Negative', milkType: 'MIXED MILK', cellRejected: false, qty: String(litres.get(cell) ?? ''), analyzerSample: m.sample_number };
  });
  const totalQty = used.reduce((s, c) => s + (litres.get(c) ?? 0), 0);
  const avg = (key: 'fat_pct' | 'snf_pct') => (totalQty > 0 ? used.reduce((s, c) => s + num((pick.get(c) as CellQuality)[key]) * (litres.get(c) ?? 0), 0) / totalQty : num((pick.get(used[0]) as CellQuality)[key]));
  const flagged = used.flatMap((c) => (pick.get(c) as CellQuality).flagged.map((f) => `${(pick.get(c) as CellQuality).sample_number} ${f}`));
  const remarks = `Recorded automatically from the QC analyzer (${rows.map((r) => r.analyzerSample).join(', ')}).${flagged.length ? ` Machine flags: ${flagged.join('; ')}.` : ''}`;
  const dcs = [...new Set(used.map((c) => (pick.get(c) as CellQuality).dc_number))];
  const out = await recorder(unit, tripId, {
    qc_status: 'accepted', accepted: true, received_fat_pct: r2(avg('fat_pct')), received_snf_pct: r2(avg('snf_pct')), temperature: 4,
    received_quality: rows, tests_completed: 'Analyzer (automatic)', remarks, dc_number: dcs.join(', '), auto_from_analyzer: true,
  });
  return out.ok ? `QC completed automatically for trip ${tripId} (${rows.map((r) => `${r.cell} fat ${r.fat} SNF ${r.snf}`).join(', ')})` : `QC could not be completed automatically for trip ${tripId}: ${out.message}`;
}

/** A tanker sample arrived: every open trip that carries this DC may now be ready for QC. */
export async function autoCompleteQcForDc(unit: string, dcNumber: string, key: string): Promise<string[]> {
  const { data, error } = await supabase.from('trip_loadings').select('trip_id, dc_number').in('dc_number', [...new Set([dcNumber, key])]);
  if (error) throw error;
  const ids = [...new Set(((data ?? []) as Row[]).filter((l) => dcKey(String(l.dc_number)) === key).map((l) => Number(l.trip_id)))];
  const notes: string[] = [];
  for (const id of ids) { const n = await autoCompleteQcForTrip(unit, id); if (n) notes.push(n); }
  return notes;
}
