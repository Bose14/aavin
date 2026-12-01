/**
 * CC to CC dispatches (dairy transfers of milk) as Milk ACK statement lines: what we sent against what the other
 * CC reported back. Only products counted in litres are milk; butter, SMP and the like are not part of this statement.
 */
import type { AckInput } from './milkAck';

export interface TransferForAck {
  id: number; transfer_date: string; sent_at: string | null; status: string; unit: string; product_code: string;
  vehicle_number: string; dc_number: string | null; destination_code: string; destination_name: string;
  sent_qty: number; sent_fat_pct: number | null; sent_snf_pct: number | null;
  received_qty: number | null; received_fat_pct: number | null; received_snf_pct: number | null;
}

/** Statement milk-type code of a product (the statement uses short codes). */
export function ackMilkType(productCode: string): string {
  if (productCode === 'SKIM_MILK') return 'SSM';
  if (productCode === 'WHOLE_MILK') return 'RCM';
  return productCode.replace(/_/g, ' ').slice(0, 8);
}

/** MOR before noon (Indian time), EVE after; the transfer date's shift when the time is unknown. */
export function ackShift(sentAt: string | null): string {
  if (!sentAt) return 'MOR';
  const hour = new Date(new Date(sentAt).getTime() + 5.5 * 3600 * 1000).getUTCHours();
  return hour < 12 ? 'MOR' : 'EVE';
}

export function transfersToAckInputs(transfers: TransferForAck[]): AckInput[] {
  return transfers
    .filter((t) => t.unit === 'L' && t.sent_qty > 0)
    .map((t) => ({
      date: t.transfer_date,
      shift: ackShift(t.sent_at),
      kind: 'CC',
      route: '',
      milk_type: ackMilkType(t.product_code),
      team: '',
      code: null,
      name: `${t.destination_name.toUpperCase()} (CC TO CC)`,
      dest: t.destination_code,
      tanker: t.vehicle_number,
      inv_no: t.dc_number ?? '',
      qty: t.sent_qty,
      fat: t.sent_fat_pct ?? 0,
      snf: t.sent_snf_pct ?? 0,
      ack: t.received_qty != null && t.status !== 'in_transit'
        ? { qty: t.received_qty, fat: t.received_fat_pct ?? 0, snf: t.received_snf_pct ?? 0 }
        : null,
    }));
}
