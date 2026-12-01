/**
 * Transfers of milk / products from this dairy to another dairy. Pure helpers: no database access.
 */
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface TransferInput {
  product_id: number; destination_id: number; transfer_date: string; sent_at: string | null;
  vehicle_number: string; driver_name: string | null; driver_phone: string | null; dc_number: string | null; seal_number: string | null;
  sent_qty: number; sent_fat_pct: number | null; sent_snf_pct: number | null; remarks: string | null;
}

const clean = (v: unknown): string | null => {
  const s = String(v ?? '').trim();
  return s === '' ? null : s;
};

function pct(v: unknown, label: string): { value: number | null; error?: string } {
  if (v === null || v === undefined || String(v).trim() === '') return { value: null };
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 100) return { value: null, error: `Enter a valid ${label}.` };
  return { value: n };
}

export function validateTransfer(body: Record<string, unknown>): { error?: string; value?: TransferInput } {
  const product_id = Number(body.product_id);
  const destination_id = Number(body.destination_id);
  const date = String(body.transfer_date ?? '').slice(0, 10);
  const qty = Number(body.sent_qty);
  const vehicle = clean(body.vehicle_number)?.toUpperCase();
  if (!Number.isInteger(product_id) || product_id <= 0) return { error: 'Choose the product sent.' };
  if (!Number.isInteger(destination_id) || destination_id <= 0) return { error: 'Choose the destination dairy.' };
  if (!DATE_RE.test(date)) return { error: 'Enter the transfer date.' };
  if (!vehicle) return { error: 'Enter the vehicle number.' };
  if (!Number.isFinite(qty) || qty <= 0) return { error: 'Enter the quantity sent.' };
  const fat = pct(body.sent_fat_pct, 'fat %');
  if (fat.error) return { error: fat.error };
  const snf = pct(body.sent_snf_pct, 'SNF %');
  if (snf.error) return { error: snf.error };
  const sentAt = clean(body.sent_at);
  if (sentAt && Number.isNaN(new Date(sentAt).getTime())) return { error: 'Enter a valid dispatch time.' };
  return {
    value: {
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
}

export function validateReceipt(body: Record<string, unknown>): { error?: string; value?: ReceiptInput } {
  const status = body.status === 'rejected' ? 'rejected' : 'received';
  const num = (v: unknown, label: string): { value: number | null; error?: string } => {
    if (v === null || v === undefined || String(v).trim() === '') return { value: null };
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return { value: null, error: `Enter a valid ${label}.` };
    return { value: n };
  };
  const qty = num(body.received_qty, 'quantity received');
  if (qty.error) return { error: qty.error };
  if (status === 'received' && (qty.value == null || qty.value <= 0)) return { error: 'Enter the quantity the other dairy received.' };
  const fat = pct(body.received_fat_pct, 'fat %');
  if (fat.error) return { error: fat.error };
  const snf = pct(body.received_snf_pct, 'SNF %');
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
