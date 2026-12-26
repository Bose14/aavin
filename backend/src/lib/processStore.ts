import { supabase } from '../supabase';
import { MfgError, assertDayOpen, audit } from './mfgStore';
import { trackedProducts } from './mfgCloseStore';
import { stockBalances } from './mfgBatchStore';
import { postingError } from './stockMessage';
import { fetchAllPages } from './paging';
import { DATE_RE, num, todayIst } from './common';
import { buildProcess, capacityUse, partyAccounts, processLoss, THROUGHPUT_TYPES, type ConversionSum, type PartyEntry, type ProcessLineInput, type ProcessType } from './processEntry';

const check = (error: { message: string } | null) => { if (error) throw new Error(error.message); };

async function processTypes(unit: string): Promise<Array<ProcessType & { is_active: boolean }>> {
  const { data, error } = await supabase.from('mfg_process_types').select('id, name, norm_fat_loss_pct, norm_snf_loss_pct, is_active').eq('dairy_unit_id', unit).order('name');
  check(error);
  return (data ?? []).map((t) => ({
    id: Number(t.id), name: String(t.name), is_active: !!t.is_active,
    norm_fat_loss_pct: t.norm_fat_loss_pct == null ? null : Number(t.norm_fat_loss_pct), norm_snf_loss_pct: t.norm_snf_loss_pct == null ? null : Number(t.norm_snf_loss_pct),
  }));
}

/** Everything the Process Entry screen needs: processes, products with their stock, recent entries, capacities, other unions' entries. */
export async function processScreen(unit: string) {
  const [types, products, balances, recent, caps, party] = await Promise.all([
    processTypes(unit), trackedProducts(unit), stockBalances(unit),
    supabase.from('mfg_conversions').select('id, conv_no, entry_date, process_id, lines, status, remarks, created_by_name').eq('dairy_unit_id', unit).order('id', { ascending: false }).limit(100),
    supabase.from('mfg_capacities').select('product_id, per_day').eq('dairy_unit_id', unit),
    supabase.from('mfg_party_entries').select('id, entry_date, party, product_id, entry_type, qty, fat_pct, snf_pct, remarks, cancelled').eq('dairy_unit_id', unit).order('id', { ascending: false }).limit(100),
  ]);
  check(recent.error); check(caps.error); check(party.error);
  return {
    types,
    products: products.map((p) => {
      const b = balances.find((x) => x.product_id === p.id);
      const kg = Number(b?.qty_kg ?? 0);
      return {
        ...p, stock: Number((p.unit.toLowerCase() === 'l' ? b?.qty_l : p.unit.toLowerCase() === 'nos' ? b?.qty_nos : b?.qty_kg) ?? 0),
        fat_pct: kg > 0 ? (Number(b?.kg_fat ?? 0) / kg) * 100 : 0, snf_pct: kg > 0 ? (Number(b?.kg_snf ?? 0) / kg) * 100 : 0,
      };
    }),
    entries: recent.data ?? [], capacities: caps.data ?? [], party_entries: party.data ?? [],
  };
}

export async function saveProcessType(unit: string, body: Record<string, unknown>) {
  const name = String(body.name ?? '').trim();
  if (!name || name.length > 60) throw new MfgError('Enter the process name (up to 60 letters).');
  const norm = (v: unknown, label: string) => {
    if (v == null || String(v).trim() === '') return null;
    const n = Number(v);
    if (!(n >= 0 && n <= 100)) throw new MfgError(`${label} must be between 0 and 100.`);
    return n;
  };
  const row = { name, norm_fat_loss_pct: norm(body.norm_fat_loss_pct, 'Fat loss norm'), norm_snf_loss_pct: norm(body.norm_snf_loss_pct, 'SNF loss norm'), is_active: body.is_active !== false };
  const id = Number(body.id ?? 0);
  const q = id ? supabase.from('mfg_process_types').update(row).eq('id', id).eq('dairy_unit_id', unit) : supabase.from('mfg_process_types').insert({ ...row, dairy_unit_id: unit });
  const { error } = await q;
  if (error?.code === '23505') throw new MfgError(`${name} is already in the list.`);
  check(error);
  return { ok: true };
}

export async function postProcess(unit: string, userId: string, userName: string, body: Record<string, unknown>) {
  const date = String(body.entry_date ?? '');
  if (!DATE_RE.test(date) || date > todayIst()) throw new MfgError('Choose the date (not in the future).');
  const type = (await processTypes(unit)).find((t) => t.id === Number(body.process_id) && t.is_active);
  if (!type) throw new MfgError('Choose the process.');
  await assertDayOpen(unit, date);
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 30) as ProcessLineInput[] : []);
  const r = buildProcess(type.name, await trackedProducts(unit), list(body.inputs), list(body.outputs));
  if (r.errors.length) throw new MfgError(r.errors.join(' '));
  const { data, error } = await supabase.rpc('mfg_post_conversion', {
    p: {
      dairy_unit_id: Number(unit), entry_date: date, process_id: type.id, user_id: Number(userId), user_name: userName,
      remarks: String(body.remarks ?? '').trim().slice(0, 200) || null, lines: r.lines, is_packing: r.is_packing,
      in_kg_fat: r.in_kg_fat, in_kg_snf: r.in_kg_snf, out_kg_fat: r.out_kg_fat, out_kg_snf: r.out_kg_snf, ledger: r.ledger,
    },
  });
  if (error) throw await postingError(unit, error, r.ledger);
  await audit(unit, 'conversion', Number(data), 'posted', null, 'posted', userId, userName, { process: type.name });
  return { id: Number(data) };
}

export async function cancelProcess(unit: string, userId: string, userName: string, id: number) {
  const { error } = await supabase.rpc('mfg_post_conversion', { p: { dairy_unit_id: Number(unit), cancel_id: id, user_id: Number(userId) } });
  if (error) throw await postingError(unit, error, []);
  await audit(unit, 'conversion', id, 'cancelled', 'posted', 'cancelled', userId, userName);
  return { ok: true };
}

export async function saveCapacity(unit: string, userName: string, body: Record<string, unknown>) {
  const productId = Number(body.product_id);
  if (!(await trackedProducts(unit)).some((p) => p.id === productId)) throw new MfgError('Choose the product.');
  const perDay = num(body.per_day);
  if (!(perDay > 0)) throw new MfgError('Enter the capacity per day.');
  const { error } = await supabase.from('mfg_capacities').upsert({ dairy_unit_id: unit, product_id: productId, per_day: perDay, updated_by: userName, updated_at: new Date().toISOString() }, { onConflict: 'dairy_unit_id,product_id' });
  check(error);
  return { ok: true };
}

export async function addPartyEntry(unit: string, userId: string, userName: string, body: Record<string, unknown>) {
  const date = String(body.entry_date ?? '');
  if (!DATE_RE.test(date) || date > todayIst()) throw new MfgError('Choose the date (not in the future).');
  const party = String(body.party ?? '').trim().slice(0, 80);
  if (!party) throw new MfgError('Enter the union or federation name.');
  const productId = Number(body.product_id);
  if (!(await trackedProducts(unit)).some((p) => p.id === productId)) throw new MfgError('Choose the product.');
  const type = String(body.entry_type ?? '');
  if (!['opening', 'receipt', 'disposal'].includes(type)) throw new MfgError('Choose opening, receipt or disposal.');
  const qty = num(body.qty);
  if (!(qty > 0)) throw new MfgError('Enter the quantity.');
  const fat = num(body.fat_pct); const snf = num(body.snf_pct);
  if (!(fat >= 0 && snf >= 0 && fat + snf <= 100.0001)) throw new MfgError('Fat and SNF must be between 0 and 100 together.');
  const { error } = await supabase.from('mfg_party_entries').insert({
    dairy_unit_id: unit, entry_date: date, party, product_id: productId, entry_type: type, qty, fat_pct: fat, snf_pct: snf,
    remarks: String(body.remarks ?? '').trim().slice(0, 200) || null, created_by: Number(userId), created_by_name: userName,
  });
  check(error);
  return { ok: true };
}

/** A wrong entry is marked cancelled and stays on record. */
export async function cancelPartyEntry(unit: string, userId: string, userName: string, id: number) {
  const { data, error } = await supabase.from('mfg_party_entries').update({ cancelled: true }).eq('id', id).eq('dairy_unit_id', unit).select('id');
  check(error);
  if (!data?.length) throw new MfgError('Entry not found', 404);
  await audit(unit, 'party_entry', id, 'cancelled', null, 'cancelled', userId, userName);
  return { ok: true };
}

/** The process, capacity and other-union parts of the audit reports for a period. */
export async function processAudit(unit: string, from: string, to: string) {
  const [types, products, entries, caps, moves, party] = await Promise.all([
    processTypes(unit), trackedProducts(unit),
    fetchAllPages<ConversionSum>((a, b) => supabase.from('mfg_conversions').select('entry_date, process_id, status, is_packing, in_kg_fat, in_kg_snf, out_kg_fat, out_kg_snf')
      .eq('dairy_unit_id', unit).gte('entry_date', from).lte('entry_date', to).order('id').range(a, b) as never),
    supabase.from('mfg_capacities').select('product_id, per_day').eq('dairy_unit_id', unit),
    fetchAllPages<Parameters<typeof capacityUse>[1][number]>((a, b) => supabase.from('mfg_stock_ledger').select('product_id, entry_date, movement_type, qty_kg, qty_l, qty_nos')
      .eq('dairy_unit_id', unit).in('movement_type', THROUGHPUT_TYPES).gte('entry_date', from).lte('entry_date', to).order('id').range(a, b) as never),
    fetchAllPages<PartyEntry>((a, b) => supabase.from('mfg_party_entries').select('entry_date, party, product_id, entry_type, qty, fat_pct, snf_pct, cancelled')
      .eq('dairy_unit_id', unit).lte('entry_date', to).order('id').range(a, b) as never),
  ]);
  check(entries.error); check(caps.error); check(moves.error); check(party.error);
  const capacities = (caps.data ?? []).flatMap((c) => {
    const p = products.find((x) => x.id === Number(c.product_id));
    return p ? [{ product_id: p.id, name: p.name, unit: p.unit, per_day: Number(c.per_day) }] : [];
  });
  return {
    loss: processLoss(entries.data ?? [], types),
    capacity: capacityUse(capacities, moves.data ?? [], from, to),
    parties: partyAccounts(party.data ?? [], products, from, to),
  };
}
