import { DATE_RE, milkMode, r3, type MilkMode } from './common';
/**
 * Transfers of milk / products from this dairy to another dairy. Pure helpers: no database access.
 */

export interface TransferInput {
  product_id: number; destination_id: number; transfer_date: string; sent_at: string | null;
  vehicle_number: string; driver_name: string | null; driver_phone: string | null; dc_number: string | null; seal_number: string | null;
  sent_qty: number; sent_fat_pct: number | null; sent_snf_pct: number | null; remarks: string | null;
  /** Despatch note details; left out of the object when the form did not send them (so an edit keeps what is stored). */
  cells?: TransferCell[] | null;
  milk_mode?: MilkMode | null;
  transporter?: string | null; vehicle_status?: 'Approved' | 'Alternate' | null;
  empty_arrival_at?: string | null; expected_delivery_at?: string | null;
  top_seal_no?: string | null; door_seal_no?: string | null;
  sealed_by?: string | null; tested_by?: string | null; incharge_name?: string | null;
}

export interface TransferCell {
  cell_key: 'FC' | 'MC' | 'BC'; quantity_litres: number; fat_pct: number | null; snf_pct: number | null;
  cob: 'Negative' | 'Positive' | null; temperature: number | null; mbrt: string | null; seal_no: string | null;
}

/** The compartments of the despatch note: the quantity is their total, fat and SNF their litre-weighted averages. */
export function validateTransferCells(raw: unknown): { error?: string; cells?: TransferCell[]; qty?: number; fat?: number | null; snf?: number | null } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'Enter the litres of at least one compartment.' };
  const cells: TransferCell[] = [];
  const seen = new Set<string>();
  let qty = 0; let fatL = 0; let fatB = 0; let snfL = 0; let snfB = 0;
  for (const c of raw as Array<Record<string, unknown>>) {
    const key = String(c?.cell_key ?? '').toUpperCase();
    if (key !== 'FC' && key !== 'MC' && key !== 'BC') return { error: `Unknown compartment "${String(c?.cell_key ?? '')}".` };
    if (seen.has(key)) return { error: `Compartment ${key} is entered twice.` };
    seen.add(key);
    const litres = Number(c.quantity_litres);
    if (!Number.isFinite(litres) || litres <= 0) return { error: `Compartment ${key}: litres must be greater than zero.` };
    const fat = pct(c.fat_pct, `fat % of ${key}`);
    const snf = pct(c.snf_pct, `SNF % of ${key}`);
    if (fat.error || snf.error) return { error: fat.error || snf.error };
    const cob = clean(c.cob);
    if (cob && cob !== 'Negative' && cob !== 'Positive') return { error: `Compartment ${key}: COB must be Negative or Positive.` };
    const tempRaw = clean(c.temperature);
    const temp = tempRaw == null ? null : Number(tempRaw);
    if (temp != null && (!Number.isFinite(temp) || temp < 0 || temp > 100)) return { error: `Compartment ${key}: enter a valid temperature.` };
    cells.push({
      cell_key: key, quantity_litres: r3(litres), fat_pct: fat.value, snf_pct: snf.value,
      cob: (cob as TransferCell['cob']) ?? null, temperature: temp, mbrt: clean(c.mbrt), seal_no: clean(c.seal_no)?.toUpperCase() ?? null,
    });
    qty += litres;
    if (fat.value != null) { fatL += litres * fat.value; fatB += litres; }
    if (snf.value != null) { snfL += litres * snf.value; snfB += litres; }
  }
  return {
    cells, qty: r3(qty),
    fat: fatB > 0 ? Math.round((fatL / fatB) * 100) / 100 : null,
    snf: snfB > 0 ? Math.round((snfL / snfB) * 100) / 100 : null,
  };
}

const clean = (v: unknown): string | null => {
  const s = String(v ?? '').trim();
  return s === '' ? null : s;
};

function pct(v: unknown, label: string): { value: number | null; error?: string } {
  if (v === null || v === undefined || String(v).trim() === '') return { value: null };
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) return { value: null, error: `Enter a valid ${label}.` };
  return { value: n };
}

export function validateTransfer(body: Record<string, unknown>): { error?: string; value?: TransferInput } {
  const product_id = Number(body.product_id);
  const destination_id = Number(body.destination_id);
  const date = String(body.transfer_date ?? '').slice(0, 10);
  let qty = Number(body.sent_qty);
  const vehicle = clean(body.vehicle_number)?.toUpperCase();
  // with a compartment breakdown the totals come from it
  let cellsOut: TransferCell[] | undefined;
  let cellFat: number | null | undefined;
  let cellSnf: number | null | undefined;
  if (body.cells !== undefined && body.cells !== null) {
    const c = validateTransferCells(body.cells);
    if (c.error) return { error: c.error };
    cellsOut = c.cells; qty = c.qty as number; cellFat = c.fat; cellSnf = c.snf;
  }
  if (!Number.isInteger(product_id) || product_id <= 0) return { error: 'Choose the product sent.' };
  if (!Number.isInteger(destination_id) || destination_id <= 0) return { error: 'Choose the destination dairy.' };
  if (!DATE_RE.test(date)) return { error: 'Enter the transfer date.' };
  if (!vehicle) return { error: 'Enter the vehicle number.' };
  if (!Number.isFinite(qty) || qty <= 0) return { error: 'Enter the quantity sent.' };
  const fat = cellsOut ? { value: cellFat ?? null } : pct(body.sent_fat_pct, 'fat %');
  if ('error' in fat && fat.error) return { error: fat.error };
  const snf = cellsOut ? { value: cellSnf ?? null } : pct(body.sent_snf_pct, 'SNF %');
  if ('error' in snf && snf.error) return { error: snf.error };
  const sentAt = clean(body.sent_at);
  if (sentAt && Number.isNaN(new Date(sentAt).getTime())) return { error: 'Enter a valid dispatch time.' };
  const when = (v: unknown, label: string): { value?: string | null; error?: string } => {
    if (v === undefined) return {};
    const t = clean(v);
    if (t && Number.isNaN(new Date(t).getTime())) return { error: `Enter a valid ${label}.` };
    return { value: t };
  };
  const arrival = when(body.empty_arrival_at, 'empty tanker arrival time');
  const expected = when(body.expected_delivery_at, 'anticipated delivery time');
  if (arrival.error || expected.error) return { error: arrival.error || expected.error };
  const status = clean(body.vehicle_status);
  if (status && status !== 'Approved' && status !== 'Alternate') return { error: 'Vehicle must be Approved or Alternate.' };
  if (clean(body.milk_mode) && !milkMode(body.milk_mode)) return { error: 'Unknown mode of milk.' };
  const text = (key: string, upper = false): Record<string, string | null> => {
    if (body[key] === undefined) return {};
    const v = clean(body[key]);
    return { [key]: v && upper ? v.toUpperCase() : v };
  };
  return {
    value: {
      ...(cellsOut ? { cells: cellsOut } : {}),
      ...(body.milk_mode !== undefined ? { milk_mode: milkMode(body.milk_mode) } : {}),
      ...(arrival.value !== undefined ? { empty_arrival_at: arrival.value } : {}),
      ...(expected.value !== undefined ? { expected_delivery_at: expected.value } : {}),
      ...(body.vehicle_status !== undefined ? { vehicle_status: (status as 'Approved' | 'Alternate' | null) ?? null } : {}),
      ...text('transporter'), ...text('top_seal_no', true), ...text('door_seal_no', true),
      ...text('sealed_by'), ...text('tested_by'), ...text('incharge_name'),
      product_id, destination_id, transfer_date: date, sent_at: sentAt, vehicle_number: vehicle,
      driver_name: clean(body.driver_name), driver_phone: clean(body.driver_phone), dc_number: clean(body.dc_number),
      seal_number: clean(body.seal_number)?.toUpperCase() ?? null, sent_qty: r3(qty),
      sent_fat_pct: fat.value, sent_snf_pct: snf.value, remarks: clean(body.remarks),
    },
  };
}

export interface ReceiptInput {
  status: 'received' | 'rejected'; received_at: string | null; received_qty: number | null;
  received_fat_pct: number | null; received_snf_pct: number | null;
  received_gross_kg: number | null; received_tare_kg: number | null; received_ref: string | null; remarks: string | null;
  /** Compartment-wise receipt; the quantity, fat and SNF above come from it. */
  received_cells?: TransferCell[] | null;
}

export function validateReceipt(body: Record<string, unknown>): { error?: string; value?: ReceiptInput } {
  const status = body.status === 'rejected' ? 'rejected' : 'received';
  const num = (v: unknown, label: string): { value: number | null; error?: string } => {
    if (v === null || v === undefined || String(v).trim() === '') return { value: null };
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return { value: null, error: `Enter a valid ${label}.` };
    return { value: n };
  };
  // with a compartment breakdown the received totals come from it (a rejected tanker may have none)
  let cells: ReturnType<typeof validateTransferCells> | null = null;
  if (Array.isArray(body.received_cells) && body.received_cells.length > 0) {
    cells = validateTransferCells(body.received_cells);
    if (cells.error) return { error: cells.error };
  }
  const qty = cells ? { value: cells.qty as number, error: undefined } : num(body.received_qty, 'quantity received');
  if (qty.error) return { error: qty.error };
  if (status === 'received' && (qty.value == null || qty.value <= 0)) return { error: 'Enter the quantity the other dairy received.' };
  const fat = cells ? { value: cells.fat ?? null, error: undefined } : pct(body.received_fat_pct, 'fat %');
  if (fat.error) return { error: fat.error };
  const snf = cells ? { value: cells.snf ?? null, error: undefined } : pct(body.received_snf_pct, 'SNF %');
  if (snf.error) return { error: snf.error };
  const gross = num(body.received_gross_kg, 'gross weight');
  if (gross.error) return { error: gross.error };
  const tare = num(body.received_tare_kg, 'tare weight');
  if (tare.error) return { error: tare.error };
  if (gross.value != null && tare.value != null && tare.value > gross.value) return { error: 'Tare weight cannot be more than gross weight.' };
  const at = clean(body.received_at);
  if (at && Number.isNaN(new Date(at).getTime())) return { error: 'Enter a valid receipt time.' };
  return {
    value: {
      status, received_at: at, received_qty: status === 'rejected' ? (qty.value ?? 0) : qty.value,
      received_fat_pct: fat.value, received_snf_pct: snf.value, received_gross_kg: gross.value, received_tare_kg: tare.value,
      received_ref: clean(body.received_ref), remarks: clean(body.remarks),
      ...(body.received_cells !== undefined ? { received_cells: cells?.cells ?? null } : {}),
    },
  };
}

export interface TransferVariance { qty_diff: number; qty_diff_pct: number | null; fat_kg_diff: number | null; snf_kg_diff: number | null }

/** Sent minus received. Solids are only compared when both sides gave the percentages (kg only for milk in litres). */
export function transferVariance(t: {
  sent_qty: number; received_qty: number | null; sent_fat_pct: number | null; sent_snf_pct: number | null;
  received_fat_pct: number | null; received_snf_pct: number | null;
}): TransferVariance | null {
  if (t.received_qty == null) return null;
  const diff = r3(t.sent_qty - t.received_qty);
  const kg = (q: number, p: number | null) => (p == null ? null : (q * p) / 100);
  const solids = (sp: number | null, rp: number | null) => {
    const s = kg(t.sent_qty, sp); const r = kg(t.received_qty as number, rp);
    return s == null || r == null ? null : r3(s - r);
  };
  return {
    qty_diff: diff,
    qty_diff_pct: t.sent_qty > 0 ? Math.round((diff / t.sent_qty) * 10000) / 100 : null,
    fat_kg_diff: solids(t.sent_fat_pct, t.received_fat_pct),
    snf_kg_diff: solids(t.sent_snf_pct, t.received_snf_pct),
  };
}
