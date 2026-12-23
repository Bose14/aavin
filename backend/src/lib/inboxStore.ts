import { createHash } from 'node:crypto';
import { supabase } from '../supabase';
import { matchTrips } from './analyzerQuality';
import { MfgError } from './mfgStore';
import { mapFile } from './inboxParser';
import type { Row } from './json';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const LIST_COLS = 'id, source, file_name, sha256, size_bytes, file_modified_at, status, message, mapped_to, received_at, processed_at, agent_key_id, content_deleted_at';

/** A file name as the agent sent it, without any folder part. */
export const cleanFileName = (raw: string) => {
  let n = raw;
  try { n = decodeURIComponent(raw); } catch { /* keep as sent */ }
  n = n.replace(/\\/g, '/').split('/').pop() ?? '';
  return n.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200);
};

export interface Received { status: 'received' | 'mapped' | 'unmatched' | 'error' | 'duplicate'; id: number; message: string }

/** Keep a file from an agent (once: the same content again is answered "duplicate") and try to map it. */
export async function receiveFile(agent: { id: number; unit: string }, rawName: string, bytes: Buffer, modified?: string): Promise<Received> {
  const name = cleanFileName(rawName);
  if (!name) throw new MfgError('The file name is missing.', 400);
  if (!bytes.length) throw new MfgError('The file is empty.', 400);
  if (bytes.length > MAX_FILE_BYTES) throw new MfgError(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`, 413);
  const sha = createHash('sha256').update(bytes).digest('hex');
  const dup = await supabase.from('inbox_files').select('id').eq('dairy_unit_id', agent.unit).eq('sha256', sha).maybeSingle();
  if (dup.error) throw dup.error;
  if (dup.data) return { status: 'duplicate', id: Number((dup.data as Row).id), message: 'This file was already received.' };
  const when = modified && !Number.isNaN(Date.parse(modified)) ? new Date(modified).toISOString() : null;
  const ins = await supabase.from('inbox_files').insert({ dairy_unit_id: agent.unit, file_name: name, sha256: sha, size_bytes: bytes.length, content_base64: bytes.toString('base64'), file_modified_at: when, agent_key_id: agent.id }).select('id').single();
  if (ins.error) throw ins.error;
  const id = Number((ins.data as Row).id);
  return { ...(await applyMapping(agent.unit, id, name, bytes)), id };
}

async function applyMapping(unit: string, id: number, name: string, bytes: Buffer): Promise<{ status: Received['status']; message: string }> {
  let r;
  try { r = await mapFile(unit, name, bytes, id); } catch (err) { r = { status: 'error' as const, message: `Could not read the file: ${(err as Error).message}`.slice(0, 300) }; }
  const { error } = await supabase.from('inbox_files').update({ status: r.status, message: r.message, mapped_to: ('mapped_to' in r ? r.mapped_to : null) ?? null, processed_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
  return { status: r.status, message: r.message };
}

export async function listFiles(unit: string, f: { status?: string; from?: string; to?: string }): Promise<Row[]> {
  let q = supabase.from('inbox_files').select(LIST_COLS).eq('dairy_unit_id', unit).order('received_at', { ascending: false }).limit(500);
  if (f.status && f.status !== 'all') q = q.eq('status', f.status);
  if (f.from) q = q.gte('received_at', `${f.from}T00:00:00+05:30`);
  if (f.to) q = q.lte('received_at', `${f.to}T23:59:59+05:30`);
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data ?? []) as Row[];
  await matchTrips(unit, rows);
  return rows;
}

export async function getFile(unit: string, id: number): Promise<{ name: string; bytes: Buffer }> {
  const { data, error } = await supabase.from('inbox_files').select('file_name, content_base64').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new MfgError('File not found.', 404);
  const r = data as Row;
  if (r.content_base64 === null || r.content_base64 === undefined) throw new MfgError('The file was deleted after the tanker left. Its values are kept in the QC entry and in the analyzer samples.', 410);
  return { name: String(r.file_name), bytes: Buffer.from(String(r.content_base64), 'base64') };
}

/** Delete the content of one file by hand (the Files page). The row stays; the values stay in the analyzer samples and the QC entries. */
export async function deleteFileContent(unit: string, id: number): Promise<{ ok: true }> {
  const { data, error } = await supabase.from('inbox_files').select('id').eq('dairy_unit_id', unit).eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new MfgError('File not found.', 404);
  const { error: uErr } = await supabase.from('inbox_files').update({ content_base64: null, content_deleted_at: new Date().toISOString() }).eq('dairy_unit_id', unit).eq('id', id);
  if (uErr) throw uErr;
  return { ok: true };
}

/** Run the mapping again over a stored file (after a parser was added or fixed). */
export async function remapFile(unit: string, id: number): Promise<{ status: Received['status']; message: string }> {
  const f = await getFile(unit, id);
  return applyMapping(unit, id, f.name, f.bytes);
}
export async function remapUnmapped(unit: string): Promise<number> {
  const { data, error } = await supabase.from('inbox_files').select('id').eq('dairy_unit_id', unit).is('content_deleted_at', null).in('status', ['received', 'unmatched', 'error']).limit(500);
  if (error) throw error;
  const ids = ((data ?? []) as Row[]).map((r) => Number(r.id));
  for (const id of ids) await remapFile(unit, id);
  return ids.length;
}

/** Analyzer samples read from the files (newest first). */
export async function listAnalyzerResults(unit: string, f: { from?: string; to?: string; q?: string }): Promise<Row[]> {
  let q = supabase.from('qc_analyzer_results').select('id, sample_number, analysed_at, instrument_model, profile_name, dc_number, dc_key, cell, is_ignored, is_rejected, is_control, fat_pct, snf_pct, protein_pct, lactose_pct, solids_pct, acidity_pct, ph, density, freezing_point, results, inbox_file_id').eq('dairy_unit_id', unit).order('analysed_at', { ascending: false }).limit(500);
  if (f.from) q = q.gte('analysed_at', `${f.from}T00:00:00+05:30`);
  if (f.to) q = q.lte('analysed_at', `${f.to}T23:59:59+05:30`);
  if (f.q) q = q.ilike('sample_number', `%${f.q.replace(/[%_,()]/g, '')}%`);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Row[];
}
