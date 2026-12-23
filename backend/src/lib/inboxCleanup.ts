import { supabase } from '../supabase';
import { dcKey } from './analyzerXml';
import type { Row } from './json';

/**
 * Deletes the raw analyzer files of tankers that have left. A file is deleted when every sample read from it is a tanker sample
 * (it has a DC), and every trip that carries that DC has exited. Only the file content goes: the row (name, sha256, status, message)
 * stays so the same file sent again is still answered "duplicate", and the values stay in qc_analyzer_results and in the QC entry.
 * Plant samples (no tanker) and trips still on the way are never touched.
 */
export async function deleteFilesOfDepartedTankers(): Promise<{ files: number; kb: number }> {
  const { data, error } = await supabase.from('qc_analyzer_results').select('dairy_unit_id, dc_number, dc_key, inbox_file_id').not('inbox_file_id', 'is', null).limit(5000);
  if (error) throw error;
  const results = ((data ?? []) as Row[]);
  if (results.length === 0) return { files: 0, kb: 0 };

  // files that still have their content
  const fileIds = [...new Set(results.map((r) => Number(r.inbox_file_id)))];
  const live = new Map<number, number>(); // file id -> size
  for (let i = 0; i < fileIds.length; i += 200) {
    const { data: f, error: fErr } = await supabase.from('inbox_files').select('id, size_bytes').in('id', fileIds.slice(i, i + 200)).is('content_deleted_at', null).not('content_base64', 'is', null);
    if (fErr) throw fErr;
    for (const r of (f ?? []) as Row[]) live.set(Number(r.id), Number(r.size_bytes) || 0);
  }
  const candidates = results.filter((r) => live.has(Number(r.inbox_file_id)));
  if (candidates.length === 0) return { files: 0, kb: 0 };

  // the trips that carry each DC, and whether they have all left
  // a DC may be typed with leading zeros on the trip (0701) and without on the sample (701): ask for both spellings
  const raw = [...new Set(candidates.flatMap((r) => [r.dc_number, r.dc_key, ...['0', '00', '000'].map((z) => `${z}${String(r.dc_key ?? '')}`)]).filter((k): k is string => typeof k === 'string' && k !== '' && !/^0+$/.test(k)))];
  const loads: Row[] = [];
  for (let i = 0; i < raw.length; i += 200) {
    const { data: l, error: lErr } = await supabase.from('trip_loadings').select('trip_id, dc_number').in('dc_number', raw.slice(i, i + 200));
    if (lErr) throw lErr;
    loads.push(...((l ?? []) as Row[]));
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

  // a file goes only when all its samples are tanker samples of departed trips
  const ok = new Map<number, boolean>();
  for (const r of candidates) {
    const file = Number(r.inbox_file_id);
    const ids = r.dc_key ? tripsOfDc.get(`${String(r.dairy_unit_id)}|${String(r.dc_key)}`) : undefined;
    const departed = !!ids && ids.length > 0 && ids.every((t) => trips.get(t)?.status === 'exited');
    ok.set(file, (ok.get(file) ?? true) && departed);
  }
  const doomed = [...ok.entries()].filter(([, v]) => v).map(([id]) => id);
  let kb = 0;
  for (let i = 0; i < doomed.length; i += 100) {
    const chunk = doomed.slice(i, i + 100);
    const { error: uErr } = await supabase.from('inbox_files').update({ content_base64: null, content_deleted_at: new Date().toISOString() }).in('id', chunk);
    if (uErr) throw uErr;
    kb += chunk.reduce((s, id) => s + (live.get(id) ?? 0), 0) / 1024;
  }
  return { files: doomed.length, kb: Math.round(kb) };
}
