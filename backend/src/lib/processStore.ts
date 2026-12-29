import { supabase } from '../supabase';
import { MfgError, assertDayOpen, audit } from './mfgStore';
import { trackedProducts } from './mfgCloseStore';
import { stockBalances } from './mfgBatchStore';
import { postingError } from './stockMessage';
import { fetchAllPages } from './paging';
import { DATE_RE, num, todayIst } from './common';
import { buildProcess, capacityUse, OWN_SCREEN, partyAccounts, processLoss, THROUGHPUT_TYPES, type ConversionSum, type PartyEntry, type ProcessLineInput, type ProcessType } from './processEntry';

const check = (error: { message: string } | null) => { if (error) throw new Error(error.message); };

/** A process is named after the product it makes and lists what goes into it. */
export interface ProductProcess extends ProcessType { is_active: boolean; product_id: number | null; input_ids: number[] }

const normOf = (v: unknown) => (v == null ? null : Number(v));

async function processTypes(unit: string): Promise<ProductProcess[]> {
  const { data, error } = await supabase.from('mfg_process_types').select('id, name, norm_fat_loss_pct, norm_snf_loss_pct, is_active, product_id, input_ids').eq('dairy_unit_id', unit).order('name');
  check(error);
  return (data ?? []).map((t) => ({
    id: Number(t.id), name: String(t.name), is_active: !!t.is_active, product_id: t.product_id == null ? null : Number(t.product_id),
    input_ids: ((t.input_ids ?? []) as unknown[]).map(Number), norm_fat_loss_pct: normOf(t.norm_fat_loss_pct), norm_snf_loss_pct: normOf(t.norm_snf_loss_pct),
  }));
}

/** Everything the Process Entry screen needs: the products made by a process, products with their stock and recent entries. */
export async function processScreen(unit: string) {
  const [types, products, balances, recent] = await Promise.all([
    processTypes(unit), trackedProducts(unit), stockBalances(unit),
    supabase.from('mfg_conversions').select('id, conv_no, entry_date, process_id, lines, status, remarks, created_by_name').eq('dairy_unit_id', unit).order('id', { ascending: false }).limit(100),
  ]);
  check(recent.error);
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
    entries: recent.data ?? [],
  };
}

async function unitProducts(unit: string) {
  const { data, error } = await supabase.from('production_products').select('id, code, name, kind').eq('dairy_unit_id', unit);
  check(error);
  return (data ?? []).map((p) => ({ id: Number(p.id), code: String(p.code), name: String(p.name), kind: (p.kind ?? null) as string | null }));
}

/** How one product is made (what goes into it, the loss norms) and its plant capacity, as set on the product. */
export async function getProductProcess(unit: string, productId: number) {
  const [types, cap] = await Promise.all([
    processTypes(unit),
    supabase.from('mfg_capacities').select('per_day').eq('dairy_unit_id', unit).eq('product_id', productId).maybeSingle(),
  ]);
  check(cap.error);
  const t = types.find((x) => x.product_id === productId && x.is_active);
  return {
    input_ids: t?.input_ids ?? [], norm_fat_loss_pct: t?.norm_fat_loss_pct ?? null, norm_snf_loss_pct: t?.norm_snf_loss_pct ?? null,
    per_day: cap.data ? Number(cap.data.per_day) : null,
  };
}

/** Saves the product's process and capacity. No ingredients = the product is no longer made by a process; blank capacity = none. */
export async function saveProductProcess(unit: string, userId: string, userName: string, productId: number, body: Record<string, unknown>) {
  const products = await unitProducts(unit);
  const product = products.find((p) => p.id === productId);
  if (!product) throw new MfgError('Product not found', 404);
  const inputs = [...new Set((Array.isArray(body.input_ids) ? body.input_ids : []).map(Number))];
  if (inputs.length > 20) throw new MfgError('A process takes up to 20 ingredients.');
  if (inputs.some((id) => id === productId || !products.some((p) => p.id === id && p.kind))) throw new MfgError('Choose the ingredients from your own products (not the product itself).');
  if (inputs.length && (!product.kind || OWN_SCREEN.includes(product.code))) throw new MfgError(`${product.name} is not made in Process Entry.`);
  const norm = (v: unknown, label: string) => {
    if (v == null || String(v).trim() === '') return null;
    const n = Number(v);
    if (!(n >= 0 && n <= 100)) throw new MfgError(`${label} must be between 0 and 100.`);
    return n;
  };
  const fat = norm(body.norm_fat_loss_pct, 'Fat loss norm');
  const snf = norm(body.norm_snf_loss_pct, 'SNF loss norm');
  const blankCap = body.per_day == null || String(body.per_day).trim() === '';
  const perDay = num(body.per_day);
  if (!blankCap && !(perDay > 0)) throw new MfgError('Enter the capacity per day, or leave it empty.');

  const cur = (await processTypes(unit)).find((t) => t.product_id === productId);
  if (inputs.length) {
    const row = { name: product.name, input_ids: inputs, norm_fat_loss_pct: fat, norm_snf_loss_pct: snf, is_active: true };
    const { error } = cur
      ? await supabase.from('mfg_process_types').update(row).eq('id', cur.id).eq('dairy_unit_id', unit)
      : await supabase.from('mfg_process_types').insert({ ...row, dairy_unit_id: unit, product_id: productId });
    check(error);
  } else if (cur) {
    // the process stays on record for the entries already made with it
    const { error } = await supabase.from('mfg_process_types').update({ is_active: false }).eq('id', cur.id).eq('dairy_unit_id', unit);
    check(error);
  }
  const { error } = blankCap
    ? await supabase.from('mfg_capacities').delete().eq('dairy_unit_id', unit).eq('product_id', productId)
    : await supabase.from('mfg_capacities').upsert({ dairy_unit_id: unit, product_id: productId, per_day: perDay, updated_by: userName, updated_at: new Date().toISOString() }, { onConflict: 'dairy_unit_id,product_id' });
  check(error);
  await audit(unit, 'product', productId, 'process_setup', null, null, userId, userName, { inputs: inputs.length });
  return { ok: true };
}

export async function postProcess(unit: string, userId: string, userName: string, body: Record<string, unknown>) {
  const date = String(body.entry_date ?? '');
  if (!DATE_RE.test(date) || date > todayIst()) throw new MfgError('Choose the date (not in the future).');
  const type = (await processTypes(unit)).find((t) => t.id === Number(body.process_id) && t.is_active);
  if (!type) throw new MfgError('Choose the product made.');
  await assertDayOpen(unit, date);
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 30) as ProcessLineInput[] : []);
  const outputs = list(body.outputs);
  if (type.product_id != null && !outputs.some((o) => Number(o.product_id) === type.product_id)) throw new MfgError(`Enter how much ${type.name} was got.`);
  const r = buildProcess(type.name, await trackedProducts(unit), list(body.inputs), outputs);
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
