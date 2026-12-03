import { supabase } from '../supabase';
import type { CleanLine } from './productionLedger';

export interface PartyRow { id: number; name: string; kind: string; is_active: boolean }
export const PARTY_KINDS = ['union', 'dairy', 'customer', 'godown', 'plant', 'other'] as const;

export async function listParties(dairyUnitId: string): Promise<PartyRow[]> {
  const { data, error } = await supabase.from('production_parties')
    .select('id, name, kind, is_active').eq('dairy_unit_id', dairyUnitId).order('name');
  if (error) throw new Error(error.message);
  return (data ?? []) as PartyRow[];
}

/** Returns the new party, or an error text (duplicate name, bad kind). */
export async function createParty(dairyUnitId: string, userId: string, name: unknown, kind: unknown): Promise<{ party?: PartyRow; error?: string }> {
  const n = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  if (!n) return { error: 'Enter the party name.' };
  const k = typeof kind === 'string' && (PARTY_KINDS as readonly string[]).includes(kind) ? kind : 'other';
  const { data, error } = await supabase.from('production_parties')
    .insert({ dairy_unit_id: dairyUnitId, name: n.slice(0, 120), kind: k, created_by: Number(userId) })
    .select('id, name, kind, is_active').single();
  if (error) {
    if (error.code === '23505') return { error: 'A party with this name already exists.' };
    throw new Error(error.message);
  }
  return { party: data as PartyRow };
}

export async function updateParty(dairyUnitId: string, id: number, patch: { name?: unknown; kind?: unknown; is_active?: unknown }): Promise<{ error?: string }> {
  const upd: Record<string, unknown> = {};
  if (typeof patch.name === 'string') {
    const n = patch.name.trim().replace(/\s+/g, ' ');
    if (!n) return { error: 'Enter the party name.' };
    upd.name = n.slice(0, 120);
  }
  if (typeof patch.kind === 'string' && (PARTY_KINDS as readonly string[]).includes(patch.kind)) upd.kind = patch.kind;
  if (typeof patch.is_active === 'boolean') upd.is_active = patch.is_active;
  if (!Object.keys(upd).length) return { error: 'Nothing to change.' };
  const { error } = await supabase.from('production_parties').update(upd).eq('dairy_unit_id', dairyUnitId).eq('id', id);
  if (error) {
    if (error.code === '23505') return { error: 'A party with this name already exists.' };
    throw new Error(error.message);
  }
  return {};
}

export interface LineRow {
  id: number; product_id: number; entry_date: string; type_code: string; qty: number;
  party_id: number | null; party_name: string | null; account: string | null; reference: string | null; remark: string | null;
  status: 'active' | 'void'; void_reason: string | null; created_by_name: string | null; created_at: string; updated_at: string;
}

const LINE_COLS = 'id, product_id, entry_date, type_code, qty, party_id, account, reference, remark, status, void_reason, created_by, created_at, updated_at';

async function decorate(rows: Array<Record<string, unknown>>, dairyUnitId: string): Promise<LineRow[]> {
  const partyIds = [...new Set(rows.map((r) => r.party_id).filter((x): x is number => typeof x === 'number'))];
  const userIds = [...new Set(rows.map((r) => r.created_by).filter((x): x is number => typeof x === 'number'))];
  const parties = new Map<number, string>();
  const users = new Map<number, string>();
  if (partyIds.length) {
    const { data } = await supabase.from('production_parties').select('id, name').eq('dairy_unit_id', dairyUnitId).in('id', partyIds);
    for (const p of data ?? []) parties.set(p.id as number, p.name as string);
  }
  if (userIds.length) {
    const { data } = await supabase.from('users').select('id, full_name').in('id', userIds);
    for (const u of data ?? []) users.set(u.id as number, (u.full_name as string) ?? '');
  }
  return rows.map((r) => ({
    id: r.id as number, product_id: r.product_id as number, entry_date: String(r.entry_date), type_code: r.type_code as string,
    qty: Number(r.qty), party_id: (r.party_id as number | null) ?? null,
    party_name: r.party_id ? parties.get(r.party_id as number) ?? null : null,
    account: (r.account as string | null) ?? null, reference: (r.reference as string | null) ?? null, remark: (r.remark as string | null) ?? null,
    status: r.status as 'active' | 'void', void_reason: (r.void_reason as string | null) ?? null,
    created_by_name: r.created_by ? users.get(r.created_by as number) ?? null : null,
    created_at: String(r.created_at), updated_at: String(r.updated_at),
  }));
}

export async function listLines(dairyUnitId: string, productId: number, from: string, to: string): Promise<LineRow[]> {
  const { data, error } = await supabase.from('production_stock_lines').select(LINE_COLS)
    .eq('dairy_unit_id', dairyUnitId).eq('product_id', productId).gte('entry_date', from).lte('entry_date', to)
    .order('entry_date', { ascending: false }).order('id', { ascending: false });
  if (error) throw new Error(error.message);
  return decorate((data ?? []) as Array<Record<string, unknown>>, dairyUnitId);
}

async function audit(dairyUnitId: string, lineId: number, action: 'create' | 'edit' | 'void', oldValues: unknown, newValues: unknown, reason: string | null, userId: string) {
  const { error } = await supabase.from('production_audit_log').insert({
    dairy_unit_id: dairyUnitId, line_id: lineId, action, old_values: oldValues, new_values: newValues, reason, user_id: Number(userId),
  });
  if (error) throw new Error(error.message);
}

const snapshot = (r: Record<string, unknown>) => ({
  entry_date: r.entry_date, type_code: r.type_code, qty: Number(r.qty), party_id: r.party_id ?? null,
  account: r.account ?? null, reference: r.reference ?? null, remark: r.remark ?? null,
});

/** The party, if given, must belong to this dairy unit and be active. */
export async function partyAllowed(dairyUnitId: string, partyId: number | null): Promise<boolean> {
  if (partyId == null) return true;
  const { data, error } = await supabase.from('production_parties').select('id')
    .eq('dairy_unit_id', dairyUnitId).eq('id', partyId).eq('is_active', true).maybeSingle();
  if (error) throw new Error(error.message);
  return !!data;
}

export async function createLine(dairyUnitId: string, userId: string, productId: number, date: string, line: CleanLine): Promise<number> {
  const { data, error } = await supabase.from('production_stock_lines')
    .insert({ dairy_unit_id: dairyUnitId, product_id: productId, entry_date: date, ...line, created_by: Number(userId), updated_by: Number(userId) })
    .select(LINE_COLS).single();
  if (error) throw new Error(error.message);
  await audit(dairyUnitId, data.id as number, 'create', null, snapshot(data as Record<string, unknown>), null, userId);
  return data.id as number;
}

async function getLine(dairyUnitId: string, id: number) {
  const { data, error } = await supabase.from('production_stock_lines').select(LINE_COLS)
    .eq('dairy_unit_id', dairyUnitId).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data as Record<string, unknown> | null;
}

export async function editLine(dairyUnitId: string, userId: string, id: number, date: string, line: CleanLine, reason: string): Promise<{ error?: string; status?: number }> {
  const old = await getLine(dairyUnitId, id);
  if (!old) return { error: 'Entry not found.', status: 404 };
  if (old.status === 'void') return { error: 'A cancelled entry cannot be edited.', status: 400 };
  const { data, error } = await supabase.from('production_stock_lines')
    .update({ entry_date: date, ...line, updated_by: Number(userId), updated_at: new Date().toISOString() })
    .eq('dairy_unit_id', dairyUnitId).eq('id', id).select(LINE_COLS).single();
  if (error) throw new Error(error.message);
  await audit(dairyUnitId, id, 'edit', snapshot(old), snapshot(data as Record<string, unknown>), reason, userId);
  return {};
}

export async function voidLine(dairyUnitId: string, userId: string, id: number, reason: string): Promise<{ error?: string; status?: number }> {
  const old = await getLine(dairyUnitId, id);
  if (!old) return { error: 'Entry not found.', status: 404 };
  if (old.status === 'void') return { error: 'This entry is already cancelled.', status: 400 };
  const { error } = await supabase.from('production_stock_lines')
    .update({ status: 'void', void_reason: reason, voided_by: Number(userId), voided_at: new Date().toISOString(), updated_by: Number(userId), updated_at: new Date().toISOString() })
    .eq('dairy_unit_id', dairyUnitId).eq('id', id);
  if (error) throw new Error(error.message);
  await audit(dairyUnitId, id, 'void', snapshot(old), null, reason, userId);
  return {};
}

export interface AuditRow { id: number; line_id: number | null; action: string; old_values: unknown; new_values: unknown; reason: string | null; user_name: string | null; at: string }

export async function listAudit(dairyUnitId: string, from: string, to: string, limit = 500): Promise<AuditRow[]> {
  const { data, error } = await supabase.from('production_audit_log').select('id, line_id, action, old_values, new_values, reason, user_id, at')
    .eq('dairy_unit_id', dairyUnitId).gte('at', `${from}T00:00:00+05:30`).lte('at', `${to}T23:59:59+05:30`)
    .order('id', { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  const ids = [...new Set((data ?? []).map((r) => r.user_id).filter((x): x is number => typeof x === 'number'))];
  const names = new Map<number, string>();
  if (ids.length) {
    const { data: us } = await supabase.from('users').select('id, full_name').in('id', ids);
    for (const u of us ?? []) names.set(u.id as number, (u.full_name as string) ?? '');
  }
  return (data ?? []).map((r) => ({
    id: r.id as number, line_id: r.line_id as number | null, action: r.action as string, old_values: r.old_values, new_values: r.new_values,
    reason: r.reason as string | null, user_name: r.user_id ? names.get(r.user_id as number) ?? null : null, at: String(r.at),
  }));
}
