/**
 * Product stock ledgers of the production unit (the plant's daily stock register).
 * For each product and day:  C/B = O/B + receipts - disposals,  and the next day's O/B is this C/B.
 * Pure functions: no database access.
 */
export interface LedgerHead { id: number; kind: 'receipt' | 'disposal'; name: string; source: string | null; sort_order: number }
export interface LedgerEntry { head_id: number; entry_date: string; qty: number }
export interface LedgerOpening { as_of: string; qty: number }

export interface LedgerDay {
  date: string;
  ob: number;
  /** Quantity per head id (only heads with a value). */
  values: Record<number, number>;
  total_receipts: number;
  total_disposals: number;
  cb: number;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Days from `from` to `to`. The O/B of the opening date is the entered opening quantity; later days carry
 * the previous day's C/B. Days before the opening date start from nothing.
 */
export function buildLedger(input: {
  heads: LedgerHead[];
  entries: LedgerEntry[];
  opening: LedgerOpening | null;
  from: string;
  to: string;
}): LedgerDay[] {
  const { heads, entries, opening, from, to } = input;
  const kindOf = new Map(heads.map((h) => [h.id, h.kind]));
  const byDate = new Map<string, Record<number, number>>();
  let earliest: string | null = null;
  for (const e of entries) {
    if (!kindOf.has(e.head_id)) continue;
    const m = byDate.get(e.entry_date) ?? {};
    m[e.head_id] = (m[e.head_id] ?? 0) + e.qty;
    byDate.set(e.entry_date, m);
    if (earliest == null || e.entry_date < earliest) earliest = e.entry_date;
  }
  let start = from;
  if (opening && opening.as_of < start) start = opening.as_of;
  else if (!opening && earliest && earliest < start) start = earliest;

  const days: LedgerDay[] = [];
  let carry = 0;
  for (let d = start; d <= to; d = addDays(d, 1)) {
    const ob = opening && d === opening.as_of ? opening.qty : carry;
    const values = byDate.get(d) ?? {};
    let rec = 0; let dis = 0;
    for (const [id, qty] of Object.entries(values)) {
      if (kindOf.get(Number(id)) === 'receipt') rec += qty; else dis += qty;
    }
    const cb = r3(ob + rec - dis);
    if (d >= from) days.push({ date: d, ob: r3(ob), values: { ...values }, total_receipts: r3(rec), total_disposals: r3(dis), cb });
    carry = cb;
  }
  return days;
}

export interface MovementType {
  code: string; direction: 'in' | 'out'; label: string;
  needs_party: boolean; needs_remark: boolean; is_auto: boolean; sort_order: number;
}
export const ACCOUNTS = ['TCMPF', 'SALEM', 'CUDDALORE', 'OTHER'] as const;
export interface CleanLine {
  type_code: string; qty: number; party_id: number | null; account: string | null; reference: string | null; remark: string | null;
}

/** Ledger columns for one product: one per movement type, in the type's order (ids are positions, 1-based). */
export function typeHeads(types: MovementType[], opts: { wholeMilk: boolean }): Array<LedgerHead & { code: string }> {
  return types
    .filter((t) => t.code !== 'BMC_RECEIPT' || opts.wholeMilk)
    .slice().sort((a, b) => a.sort_order - b.sort_order)
    .map((t, i) => ({
      id: i + 1, kind: t.direction === 'in' ? 'receipt' as const : 'disposal' as const, name: t.label, code: t.code,
      source: t.code === 'BMC_RECEIPT' ? 'bmc_receipts' : t.code === 'DAIRY_TRANSFER' ? 'transfers_out' : null,
      sort_order: t.sort_order,
    }));
}

const clip = (v: unknown, max: number): string | null => {
  const t = typeof v === 'string' ? v.trim() : '';
  return t ? t.slice(0, max) : null;
};

/** Validates one stock line typed by the operator against its movement type's rules. */
export function validateLine(types: MovementType[], body: Record<string, unknown>): { error?: string; line?: CleanLine } {
  const type = types.find((t) => t.code === body.type_code);
  if (!type) return { error: 'Choose what kind of entry this is.' };
  if (type.is_auto) return { error: `${type.label} is filled in automatically and cannot be entered by hand.` };
  const qty = Number(body.qty);
  if (body.qty === '' || body.qty == null || !Number.isFinite(qty) || qty <= 0) return { error: 'Enter a quantity greater than zero.' };
  const party = body.party_id === '' || body.party_id == null ? null : Number(body.party_id);
  if (party != null && !Number.isInteger(party)) return { error: 'Choose a valid party.' };
  if (type.needs_party && party == null) return { error: `Choose the party for ${type.label}.` };
  const remark = clip(body.remark, 500);
  if (type.needs_remark && !remark) return { error: `Give a reason for ${type.label}.` };
  const account = body.account === '' || body.account == null ? null : String(body.account);
  if (account != null && !(ACCOUNTS as readonly string[]).includes(account)) return { error: 'Choose a valid account.' };
  return { line: { type_code: type.code, qty: r3(qty), party_id: party, account, reference: clip(body.reference, 100), remark } };
}

/** Milk received from BMCs on a day: litres and the solids that came with it. */
export interface BmcReceiptDay { litres: number; kg_fat: number; kg_snf: number; trips: number }

export function summariseReceipts(trips: Array<{ date: string; litres: number; fat_pct: number; snf_pct: number }>): Map<string, BmcReceiptDay> {
  const out = new Map<string, BmcReceiptDay>();
  for (const t of trips) {
    if (!(t.litres > 0)) continue;
    const d = out.get(t.date) ?? { litres: 0, kg_fat: 0, kg_snf: 0, trips: 0 };
    d.litres += t.litres;
    d.kg_fat += (t.litres * t.fat_pct) / 100;
    d.kg_snf += (t.litres * t.snf_pct) / 100;
    d.trips += 1;
    out.set(t.date, d);
  }
  for (const d of out.values()) { d.litres = r3(d.litres); d.kg_fat = r3(d.kg_fat); d.kg_snf = r3(d.kg_snf); }
  return out;
}

/** Just the Milk ACK row fields the production receipt needs. */
export interface AckLike {
  date: string; kind: string; is_total: boolean; acked: boolean; tanker: string;
  ack_qty: number | null; ack_kg_fat: number | null; ack_kg_snf: number | null;
}

/**
 * Milk received from BMCs per day, counted on what the dairy ACKNOWLEDGED (not the invoice quantity).
 * Skips TOTAL lines, loads not yet acknowledged, and CC rows (those are our own dispatches to other dairies).
 */
export function summariseAckReceipts(rows: AckLike[]): Map<string, BmcReceiptDay> {
  const out = new Map<string, BmcReceiptDay>();
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.is_total || r.kind !== 'BMC' || !r.acked || !((r.ack_qty ?? 0) > 0)) continue;
    const d = out.get(r.date) ?? { litres: 0, kg_fat: 0, kg_snf: 0, trips: 0 };
    d.litres += r.ack_qty ?? 0;
    d.kg_fat += r.ack_kg_fat ?? 0;
    d.kg_snf += r.ack_kg_snf ?? 0;
    const k = `${r.date}|${r.tanker}`;
    if (!seen.has(k)) { seen.add(k); d.trips += 1; }
    out.set(r.date, d);
  }
  for (const d of out.values()) { d.litres = r3(d.litres); d.kg_fat = r3(d.kg_fat); d.kg_snf = r3(d.kg_snf); }
  return out;
}
