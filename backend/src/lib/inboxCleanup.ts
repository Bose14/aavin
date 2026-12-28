import { supabase } from '../supabase';
import { dcKey } from './analyzerXml';
import { fetchAllByIds, fetchAllPages } from './paging';
import type { Row } from './json';

/** How long a file that belongs to no tanker is kept, so that a trip typed late (or a DC corrected) can still be mapped. */
export const UNMAPPED_KEEP_DAYS = 7;

/**
 * Deletes raw analyzer files that are no longer needed, in two cases:
 *  - its tanker has left: every trip that carries the sample's DC has exited;
 *  - it belongs to no tanker (plant sample, unknown DC, or nothing readable) and arrived more than UNMAPPED_KEEP_DAYS ago.
 * A file with several samples goes only when all of them qualify, so a tanker still on the way is never touched.
 * Only the file content goes: the row (name, sha256, status, message) stays so the same file sent again is still answered
 * "duplicate", and the values stay in qc_analyzer_results and in the QC entry.
 */
export async function deleteFilesOfDepartedTankers(now = Date.now()): Promise<{ files: number; kb: number }> {
  // files that still have their content (read page by page: one response stops at 1,000 rows)
  const { data: kept, error: fErr } = await fetchAllPages<Row>((a, b) =>
    supabase.from('inbox_files').select('id, size_bytes, received_at').is('content_deleted_at', null).not('content_base64', 'is', null).order('id').range(a, b) as never);
  if (fErr) throw fErr;
  const live = new Map((kept ?? []).map((r) => [Number(r.id), r]));
  if (live.size === 0) return { files: 0, kb: 0 };

  const { data: results, error } = await fetchAllByIds<Row>([...live.keys()].map(String), (ids, a, b) =>
    supabase.from('qc_analyzer_results').select('id, dairy_unit_id, dc_number, dc_key, inbox_file_id').in('inbox_file_id', ids).order('id').range(a, b) as never);
  if (error) throw error;
  const candidates = results ?? [];

  // the trips that carry each DC, and whether they have all left
  // a DC may be typed with leading zeros on the trip (0701) and without on the sample (701): ask for both spellings
  const raw = [...new Set(candidates.flatMap((r) => [r.dc_number, r.dc_key, ...['0', '00', '000'].map((z) => `${z}${String(r.dc_key ?? '')}`)]).filter((k): k is string => typeof k === 'string' && k !== '' && !/^0+$/.test(k)))];
  const loads: Row[] = [];
  for (let i = 0; i < raw.length; i += 200) {
    const { data: l, error: lErr } = await fetchAllPages<Row>((from, to) =>
      supabase.from('trip_loadings').select('id, trip_id, dc_number').in('dc_number', raw.slice(i, i + 200)).order('id').range(from, to) as never);
    if (lErr) throw lErr;
    loads.push(...(l ?? []));
  }
  const tripIds = [...new Set(loads.map((l) => Number(l.trip_id)))];
  const trips = new Map<number, { unit: string; status: string }>();
  for (let i = 0; i < tripIds.length; i += 200) {
    const { data: t, error: tErr } = await supabase.from('tanker_trips').select('id, dairy_unit_id, status').in('id', tripIds.slice(i, i + 200));
    if (tErr) throw tErr;
    for (const r of (t ?? []) as Row[]) trips.set(Number(r.id), { unit: String(r.dairy_unit_id), status: String(r.status) });
  }
  const tripsOfDc = new Map<string, number[]>(); // "<unit>|<dc key>" -> trip ids
  for (const l of loads) {
    const trip = trips.get(Number(l.trip_id));
    if (!trip) continue;
    const id = `${trip.unit}|${dcKey(String(l.dc_number))}`;
    tripsOfDc.set(id, [...(tripsOfDc.get(id) ?? []), Number(l.trip_id)]);
  }

  const old = (file: number) => Date.parse(String(live.get(file)?.received_at ?? '')) < now - UNMAPPED_KEEP_DAYS * 86_400_000;
  // a file goes only when all its samples qualify; one with no sample at all is unmapped
  const ok = new Map<number, boolean>();
  for (const r of candidates) {
    const file = Number(r.inbox_file_id);
    const ids = r.dc_key ? tripsOfDc.get(`${String(r.dairy_unit_id)}|${String(r.dc_key)}`) : undefined;
    const done = ids && ids.length > 0 ? ids.every((t) => trips.get(t)?.status === 'exited') : old(file);
    ok.set(file, (ok.get(file) ?? true) && done);
  }
  const doomed = [...live.keys()].filter((id) => ok.get(id) ?? old(id));
  let kb = 0;
  for (let i = 0; i < doomed.length; i += 100) {
    const chunk = doomed.slice(i, i + 100);
    const { error: uErr } = await supabase.from('inbox_files').update({ content_base64: null, content_deleted_at: new Date().toISOString() }).in('id', chunk);
    if (uErr) throw uErr;
    kb += chunk.reduce((sum, id) => sum + (Number(live.get(id)?.size_bytes) || 0), 0) / 1024;
  }
  return { files: doomed.length, kb: Math.round(kb) };
}
