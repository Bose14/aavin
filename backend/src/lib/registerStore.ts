import { supabase } from '../supabase';
import { MfgError, audit } from './mfgStore';
import { fetchAllPages } from './paging';
import { DATE_RE, todayIst } from './common';
import { REGISTERS, isRegister, readRows, summarise, summaryColumns, type RegisterKey, type Saved } from './registers';

type Entry = Saved & { id: number; created_by_name: string | null };

function kindOf(kind: string): RegisterKey {
  if (!isRegister(kind)) throw new MfgError('Unknown register', 404);
  return kind;
}

async function entries(unit: string, kind: RegisterKey, from: string, to: string): Promise<Entry[]> {
  const { data, error } = await fetchAllPages<Entry>((a, b) => supabase.from('mfg_register_entries').select('id, entry_date, name, data, cancelled, created_by_name')
    .eq('dairy_unit_id', unit).eq('register', kind).gte('entry_date', from).lte('entry_date', to).order('entry_date').order('id').range(a, b) as never);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getRegisterPage(unit: string, rawKind: string, from: string, to: string) {
  const kind = kindOf(rawKind);
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) throw new MfgError('Choose the from and to dates.');
  const list = await entries(unit, kind, from, to);
  // the names already in use (and how each was last filled) start the next day's lines
  const { data: recent, error } = await supabase.from('mfg_register_entries').select('name, data, entry_date')
    .eq('dairy_unit_id', unit).eq('register', kind).eq('cancelled', false).order('entry_date', { ascending: false }).order('id', { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  const names = new Map<string, { name: string; data: Record<string, string | number> }>();
  for (const r of recent ?? []) if (!names.has(String(r.name).toLowerCase())) names.set(String(r.name).toLowerCase(), { name: String(r.name), data: r.data as Record<string, string | number> });
  return { ...REGISTERS[kind], entries: list, summary: summarise(kind, list), summary_columns: summaryColumns(kind), known: [...names.values()] };
}

export async function registerEntries(unit: string, rawKind: string, from: string, to: string) {
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) throw new MfgError('Choose the from and to dates.');
  const kind = kindOf(rawKind);
  return { kind, entries: await entries(unit, kind, from, to) };
}

export async function addRegisterRows(unit: string, userId: string, userName: string, rawKind: string, body: Record<string, unknown>) {
  const kind = kindOf(rawKind);
  const date = String(body.entry_date ?? '');
  if (!DATE_RE.test(date) || date > todayIst()) throw new MfgError('Choose the date (not in the future).');
  const { errors, rows } = readRows(kind, Array.isArray(body.rows) ? body.rows.slice(0, 300) : []);
  if (errors.length) throw new MfgError(errors.slice(0, 5).join(' '));
  const { error } = await supabase.from('mfg_register_entries').insert(rows.map((r) => ({
    dairy_unit_id: unit, register: kind, entry_date: date, name: r.name, data: r.data, created_by: Number(userId), created_by_name: userName,
  })));
  if (error?.code === '23505') throw new MfgError(`One of these is already entered for ${date}. Cancel that line first to change it.`);
  if (error) throw new Error(error.message);
  return { saved: rows.length };
}

/** A wrong line is marked cancelled and stays on record. */
export async function cancelRegisterEntry(unit: string, userId: string, userName: string, id: number) {
  const { data, error } = await supabase.from('mfg_register_entries').update({ cancelled: true, cancelled_by: Number(userId), cancelled_at: new Date().toISOString() })
    .eq('id', id).eq('dairy_unit_id', unit).eq('cancelled', false).select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new MfgError('Entry not found', 404);
  await audit(unit, 'register', id, 'cancelled', null, 'cancelled', userId, userName);
  return { ok: true };
}
