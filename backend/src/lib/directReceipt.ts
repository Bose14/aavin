/** What another union reports back for a tanker sent straight from the BMCs. Pure: no database access. */

export interface DirectLoading { bmc_id: number | string; dc_number: string; cell_key: string; quantity_litres: number | string }
export interface DirectReceiptCell { bmc_id: string; dc_number: string; cell_key: string; quantity_litres: number; fat_pct: number; snf_pct: number }
export interface DirectReceipt {
  status: 'received' | 'rejected'; received_at: string | null; received_ref: string | null;
  received_gross_kg: number | null; received_tare_kg: number | null; remarks: string | null; cells: DirectReceiptCell[];
}
export interface DirectAckRow { bmc_id: string; dc_number: string; ack_litres: number; ack_fat_pct: number; ack_snf_pct: number }

const text = (v: unknown) => String(v ?? '').trim() || null;
const num = (v: unknown) => (v === null || v === undefined || String(v).trim() === '' ? null : Number(v));
const round = (v: number, dp: number) => Math.round((v + Number.EPSILON) * 10 ** dp) / 10 ** dp;
const average = (cells: DirectReceiptCell[], key: 'fat_pct' | 'snf_pct', qty: number) =>
  (qty > 0 ? round(cells.reduce((s, c) => s + c.quantity_litres * c[key], 0) / qty, 4) : 0);

/**
 * Checks the receipt against the loaded lines. Accepted: every line needs its litres, fat and SNF. The per-BMC
 * acknowledgement (as in the Milk ACK statement) is the total of its lines; a rejected tanker acknowledges nothing.
 */
export function planDirectReceipt(loadings: DirectLoading[], body: Record<string, unknown>): {
  error?: string; receipt?: DirectReceipt; acks?: DirectAckRow[]; litres?: number; fat?: number; snf?: number;
} {
  const status = body.status === 'rejected' ? 'rejected' : 'received';
  const gross = num(body.received_gross_kg);
  const tare = num(body.received_tare_kg);
  if ([gross, tare].some((w) => w !== null && (!Number.isFinite(w) || w < 0))) return { error: 'Enter a valid weight.' };
  if (gross !== null && tare !== null && tare > gross) return { error: 'Tare weight cannot be more than gross weight.' };
  const at = text(body.received_at);
  if (at && Number.isNaN(new Date(at).getTime())) return { error: 'Enter a valid receipt time.' };

  const sent = (Array.isArray(body.cells) ? body.cells : []) as Array<Record<string, unknown>>;
  const cells: DirectReceiptCell[] = [];
  if (status === 'received') {
    for (const l of loadings) {
      const c = sent.find((x) => String(x.bmc_id) === String(l.bmc_id) && x.dc_number === l.dc_number && x.cell_key === l.cell_key);
      const [q, fat, snf] = [num(c?.quantity_litres), num(c?.fat_pct), num(c?.snf_pct)];
      if (q === null || fat === null || snf === null) return { error: `Enter the litres, fat and SNF received for every line (DC ${l.dc_number}, ${l.cell_key}).` };
      if (!Number.isFinite(q) || q < 0) return { error: 'Enter a valid quantity received.' };
      if (![fat, snf].every((p) => Number.isFinite(p) && p >= 0 && p <= 15)) return { error: 'Fat and SNF must be between 0 and 15.' };
      cells.push({ bmc_id: String(l.bmc_id), dc_number: l.dc_number, cell_key: l.cell_key, quantity_litres: q, fat_pct: fat, snf_pct: snf });
    }
  }

  const groups = new Map<string, DirectLoading[]>();
  for (const l of loadings) groups.set(`${l.bmc_id}|${l.dc_number}`, [...(groups.get(`${l.bmc_id}|${l.dc_number}`) ?? []), l]);
  const acks = [...groups.values()].map(([first]): DirectAckRow => {
    const mine = cells.filter((c) => c.bmc_id === String(first.bmc_id) && c.dc_number === first.dc_number);
    const qty = mine.reduce((s, c) => s + c.quantity_litres, 0);
    return { bmc_id: String(first.bmc_id), dc_number: first.dc_number, ack_litres: round(qty, 2), ack_fat_pct: average(mine, 'fat_pct', qty), ack_snf_pct: average(mine, 'snf_pct', qty) };
  });
  const litres = round(cells.reduce((s, c) => s + c.quantity_litres, 0), 2);
  return {
    receipt: { status, received_at: at, received_ref: text(body.received_ref), received_gross_kg: gross, received_tare_kg: tare, remarks: text(body.remarks), cells },
    acks, litres, fat: round(average(cells, 'fat_pct', litres), 2), snf: round(average(cells, 'snf_pct', litres), 2),
  };
}
