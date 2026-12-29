import { supabase } from '../supabase';
import { MfgError, assertDayOpen, audit } from './mfgStore';
import { trackedProducts } from './mfgCloseStore';
import { fetchAllPages } from './paging';
import { DATE_RE, num, todayIst } from './common';
import { capacityUse, partyAccounts, THROUGHPUT_TYPES, type PartyEntry } from './capacityParty';

const check = (error: { message: string } | null) => { if (error) throw new Error(error.message); };

/** The plant capacity per day of one product, as set on the product. */
export async function getCapacity(unit: string, productId: number) {
  const { data, error } = await supabase.from('mfg_capacities').select('per_day').eq('dairy_unit_id', unit).eq('product_id', productId).maybeSingle();
  check(error);
  return { per_day: data ? Number(data.per_day) : null };
}

/** Sets the capacity; blank = none. */
export async function saveCapacity(unit: string, userId: string, userName: string, productId: number, body: Record<string, unknown>) {
  // any product of this unit that is a stock product (a switched-off one too: its capacity can be set before it is turned on)
  const { data: own, error: oe } = await supabase.from('production_products').select('id, kind').eq('dairy_unit_id', unit).eq('id', productId).maybeSingle();
  check(oe);
  if (!own || own.kind == null) throw new MfgError('Choose the product.');
  const blank = body.per_day == null || String(body.per_day).trim() === '';
  const perDay = num(body.per_day);
  if (!blank && !(perDay > 0)) throw new MfgError('Enter the capacity per day, or leave it empty.');
  const { error } = blank
    ? await supabase.from('mfg_capacities').delete().eq('dairy_unit_id', unit).eq('product_id', productId)
    : await supabase.from('mfg_capacities').upsert({ dairy_unit_id: unit, product_id: productId, per_day: perDay, updated_by: userName, updated_at: new Date().toISOString() }, { onConflict: 'dairy_unit_id,product_id' });
  check(error);
  await audit(unit, 'product', productId, 'capacity', null, null, userId, userName, { per_day: blank ? null : perDay });
  return { ok: true };
}

/** Other unions' stock: the entries, the names used so far and the account of each union and product on one date. */
export async function partyStock(unit: string, date: string) {
  const day = DATE_RE.test(date) ? date : todayIst();
  const [products, all] = await Promise.all([
    trackedProducts(unit),
    fetchAllPages<PartyEntry & { id: number; remarks: string | null }>((a, b) => supabase.from('mfg_party_entries')
      .select('id, entry_date, party, product_id, entry_type, qty, fat_pct, snf_pct, remarks, cancelled').eq('dairy_unit_id', unit).order('id').range(a, b) as never),
  ]);
  check(all.error);
  const entries = all.data ?? [];
  return {
    entries: [...entries].reverse().slice(0, 100),
    parties: [...new Set(entries.map((e) => e.party))].sort(),
    balances: partyAccounts(entries, products, day, day),
    products: products.filter((p) => p.kind !== 'consumable'),
  };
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
  await assertDayOpen(unit, date);
  const { error } = await supabase.from('mfg_party_entries').insert({
    dairy_unit_id: unit, entry_date: date, party, product_id: productId, entry_type: type, qty, fat_pct: fat, snf_pct: snf,
    remarks: String(body.remarks ?? '').trim().slice(0, 200) || null, created_by: Number(userId), created_by_name: userName,
  });
  check(error);
  return { ok: true };
}

/** A wrong entry is marked cancelled and stays on record. */
export async function cancelPartyEntry(unit: string, userId: string, userName: string, id: number) {
  const { data: entry, error: fe } = await supabase.from('mfg_party_entries').select('entry_date').eq('id', id).eq('dairy_unit_id', unit).maybeSingle();
  check(fe);
  if (!entry) throw new MfgError('Entry not found', 404);
  await assertDayOpen(unit, String(entry.entry_date));
  const { error } = await supabase.from('mfg_party_entries').update({ cancelled: true }).eq('id', id).eq('dairy_unit_id', unit);
  check(error);
  await audit(unit, 'party_entry', id, 'cancelled', null, 'cancelled', userId, userName);
  return { ok: true };
}

/** The capacity and other-union parts of the audit reports for a period. */
export async function capacityAudit(unit: string, from: string, to: string) {
  const [products, caps, moves, party] = await Promise.all([
    trackedProducts(unit),
    supabase.from('mfg_capacities').select('product_id, per_day').eq('dairy_unit_id', unit),
    fetchAllPages<Parameters<typeof capacityUse>[1][number]>((a, b) => supabase.from('mfg_stock_ledger').select('product_id, entry_date, movement_type, qty_kg, qty_l, qty_nos')
      .eq('dairy_unit_id', unit).in('movement_type', THROUGHPUT_TYPES).gte('entry_date', from).lte('entry_date', to).order('id').range(a, b) as never),
    fetchAllPages<PartyEntry>((a, b) => supabase.from('mfg_party_entries').select('entry_date, party, product_id, entry_type, qty, fat_pct, snf_pct, cancelled')
      .eq('dairy_unit_id', unit).lte('entry_date', to).order('id').range(a, b) as never),
  ]);
  check(caps.error); check(moves.error); check(party.error);
  const capacities = (caps.data ?? []).flatMap((c) => {
    const p = products.find((x) => x.id === Number(c.product_id));
    return p ? [{ product_id: p.id, name: p.name, unit: p.unit, per_day: Number(c.per_day) }] : [];
  });
  return { capacity: capacityUse(capacities, moves.data ?? [], from, to), parties: partyAccounts(party.data ?? [], products, from, to) };
}
