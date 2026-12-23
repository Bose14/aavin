/**
 * What is in a received file, and which entry it belongs to.
 *
 * Step 1 (`describeFile`) works for any file. Step 2 (`mapFile`) turns the content into entries (for QC machine reports: the tanker and its
 * fat / SNF / ... readings). It needs the machine's real report format, so until a parser for it is added a file is kept as received.
 * Received files are stored as sent: when a parser is added, "Map again" in the Plant Agent screen runs it over the files already received.
 * Read so far: ResultsPlus sample XML files (QC analyzer) -> `qc_analyzer_results`.
 */
import { supabase } from '../supabase';
import { decodeXml, keyValues, parseAnalyzerSample, tankerSampleRef } from './analyzerXml';
import type { AnalyzerSample } from './analyzerXml';
import { autoCompleteQcForDc } from './autoQc';
import type { Row } from './json';
export interface MapResult { status: 'received' | 'mapped' | 'unmatched' | 'error'; message: string; mapped_to?: Record<string, unknown> }

export function describeFile(name: string, bytes: Buffer): { kind: 'csv' | 'text' | 'excel' | 'pdf' | 'xml' | 'json' | 'binary'; preview: string } {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  if (ext === 'xlsx' || ext === 'xls') return { kind: 'excel', preview: '' };
  if (ext === 'pdf' || bytes.subarray(0, 4).toString('latin1') === '%PDF') return { kind: 'pdf', preview: '' };
  const head = bytes.subarray(0, 2000);
  const printable = head.length === 0 ? 1 : head.filter((b) => b === 9 || b === 10 || b === 13 || (b >= 32 && b < 127)).length / head.length;
  if (printable < 0.9) return { kind: 'binary', preview: '' };
  const text = head.toString('utf8');
  const kind = ext === 'csv' ? 'csv' : ext === 'xml' ? 'xml' : ext === 'json' ? 'json' : 'text';
  return { kind, preview: text.slice(0, 300) };
}

export async function mapFile(unit: string, name: string, bytes: Buffer, fileId?: number): Promise<MapResult> {
  const d = describeFile(name, bytes);
  const sample = /\.xml$/i.test(name) ? parseAnalyzerSample(decodeXml(bytes)) : null;
  if (sample) return saveAnalyzerSample(unit, sample, fileId);
  return { status: 'received', message: `Saved (${d.kind} file). It is not a ResultsPlus sample file, so nothing was read from it.` };
}

/** A ResultsPlus sample: one row per analysed sample (the same sample again updates its row, so "Map again" is safe). */
async function saveAnalyzerSample(unit: string, s: AnalyzerSample, fileId?: number): Promise<MapResult> {
  const k = keyValues(s);
  const ref = tankerSampleRef(s);
  const row = { dairy_unit_id: unit, sample_guid: s.guid, sample_number: s.sample_number, analysed_at: s.analysed_at, instrument_model: s.instrument_model, instrument_serial: s.instrument_serial, profile_name: s.profile_name, dc_number: ref?.dc_number ?? null, dc_key: ref?.dc_key ?? null, cell: ref?.cell ?? null, is_ignored: s.is_ignored, is_rejected: s.is_rejected, is_control: s.is_control, ...k, results: s.values, inbox_file_id: fileId ?? null };
  // read again ("Map again") is not a new test: it must not overwrite a QC that was edited since
  const before = await supabase.from('qc_analyzer_results').select('fat_pct, snf_pct, acidity_pct, is_rejected, analysed_at').eq('dairy_unit_id', unit).eq('sample_guid', s.guid).maybeSingle();
  if (before.error) throw before.error;
  const was = before.data as Row | null;
  const same = (a: unknown, b: unknown) => (a == null || b == null ? a == b : Number(a) === Number(b));
  const changed = !was || !same(was.fat_pct, k.fat_pct) || !same(was.snf_pct, k.snf_pct) || !same(was.acidity_pct, k.acidity_pct) || was.is_rejected !== s.is_rejected || Date.parse(String(was.analysed_at)) !== Date.parse(String(s.analysed_at));
  const { data, error } = await supabase.from('qc_analyzer_results').upsert(row, { onConflict: 'dairy_unit_id,sample_guid' }).select('id').single();
  if (error) throw error;
  // a tanker sample may complete the QC of its trip; a failure there never loses the sample that was just saved
  let qcNote = '';
  if (ref) { try { qcNote = (await autoCompleteQcForDc(unit, ref.dc_number, ref.dc_key, changed ? { sample_number: s.sample_number, analysed_at: s.analysed_at, cell: ref.cell } : undefined)).map((n) => ` ${n}.`).join(''); } catch (err) { console.error('[auto-qc]', (err as Error).message); } }
  const show = (n: number | null) => (n === null ? '-' : String(n));
  return { status: 'mapped', message: `Sample ${s.sample_number}${ref ? ` (DC ${ref.dc_number}, ${ref.cell})` : ''}: fat ${show(k.fat_pct)}, SNF ${show(k.snf_pct)}, protein ${show(k.protein_pct)}.${qcNote}`, mapped_to: { analyzer_result_id: Number((data as Row).id), sample_number: s.sample_number } };
}
