import { createHash, randomBytes } from 'node:crypto';
import { supabase } from '../supabase';
import { MfgError } from './mfgStore';
import type { Row } from './json';

/** Keys for the plant agent (the program on a plant PC). Only the SHA-256 of a key is stored; the key itself is shown once, when it is made. */
export const ONLINE_MS = 3 * 60 * 1000;
const hash = (key: string) => createHash('sha256').update(key).digest('hex');

export async function createAgentKey(unit: string, name: string, by: string): Promise<{ id: number; key: string }> {
  const label = name.trim().slice(0, 60);
  if (!label) throw new MfgError('Give the agent a name, for example the PC or section it runs on.', 400);
  const key = `avk_${randomBytes(32).toString('base64url')}`;
  const { data, error } = await supabase.from('agent_keys').insert({ dairy_unit_id: unit, name: label, key_hash: hash(key), key_prefix: key.slice(0, 8), created_by: by }).select('id').single();
  if (error) throw error;
  return { id: Number((data as Row).id), key };
}

export interface AgentWho { id: number; unit: string }
/** Who a key belongs to (null when it is unknown or revoked). */
export async function verifyAgentKey(header: string | undefined): Promise<AgentWho | null> {
  const m = /^Bearer (avk_[A-Za-z0-9_-]{20,})$/.exec(String(header ?? '').trim());
  if (!m) return null;
  const { data, error } = await supabase.from('agent_keys').select('id, dairy_unit_id, revoked_at').eq('key_hash', hash(m[1])).maybeSingle();
  if (error) throw error;
  const r = data as Row | null;
  return r && !r.revoked_at ? { id: Number(r.id), unit: String(r.dairy_unit_id) } : null;
}

export async function touchAgent(id: number, info: { version?: unknown; host?: unknown; pending?: unknown }): Promise<void> {
  const pending = Number(info.pending);
  const patch: Record<string, unknown> = { last_seen_at: new Date().toISOString() };
  if (info.version != null) patch.agent_version = String(info.version).slice(0, 20);
  if (info.host != null) patch.agent_host = String(info.host).slice(0, 60);
  if (Number.isInteger(pending) && pending >= 0) patch.pending_files = pending;
  const { error } = await supabase.from('agent_keys').update(patch).eq('id', id);
  if (error) throw error;
}

export async function listAgents(unit: string): Promise<Row[]> {
  const { data, error } = await supabase.from('agent_keys').select('id, name, key_prefix, created_at, created_by, last_seen_at, agent_version, agent_host, pending_files, revoked_at').eq('dairy_unit_id', unit).order('id', { ascending: false });
  if (error) throw error;
  const now = Date.now();
  return ((data ?? []) as Row[]).map((a) => ({ ...a, online: !a.revoked_at && !!a.last_seen_at && now - new Date(String(a.last_seen_at)).getTime() < ONLINE_MS }));
}

export async function revokeAgentKey(unit: string, id: number): Promise<void> {
  const { data, error } = await supabase.from('agent_keys').update({ revoked_at: new Date().toISOString() }).eq('id', id).eq('dairy_unit_id', unit).is('revoked_at', null).select('id');
  if (error) throw error;
  if (!(data as Row[] | null)?.length) throw new MfgError('That agent was not found or is already switched off.', 404);
}
