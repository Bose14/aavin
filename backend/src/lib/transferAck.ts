/**
 * CC to CC dispatches (dairy transfers of milk) as Milk ACK statement lines, laid out as on the printed statement:
 * kind CC, no route, our dairy's code, no name, the destination in DEST, the DC no as the invoice no; what we sent
 * against what the other CC reported back. Only products counted in litres are milk; butter, SMP and the like are not part of this statement.
 */
import type { AckInput } from './milkAck';
import { milkModeLabel } from './common';

export interface TransferForAck {
  id: number; transfer_date: string; sent_at: string | null; status: string; unit: string; product_code: string;
  vehicle_number: string; dc_number: string | null; destination_code: string; destination_name: string;
  sent_qty: number; sent_fat_pct: number | null; sent_snf_pct: number | null;
  milk_mode?: string | null;
  received_qty: number | null; received_fat_pct: number | null; received_snf_pct: number | null;
}

/** Statement milk-type code of a product (the statement uses short codes). */
export function ackMilkType(productCode: string): string {
  if (productCode === 'SKIM_MILK') return 'SSM';
  if (productCode === 'WHOLE_MILK') return 'RCM';
  return productCode.replace(/_/g, ' ').slice(0, 8);
}

/** The statement's code for our own dairy as the sender of a CC to CC dispatch (as on the printed statement). */
export const OWN_DAIRY_CC_CODE = 1;

export function transfersToAckInputs(transfers: TransferForAck[]): AckInput[] {
  return transfers
    .filter((t) => t.unit === 'L' && t.sent_qty > 0)
    .map((t) => ({
      date: t.transfer_date,
      shift: '',
      kind: 'CC',
      route: '',
      milk_type: ackMilkType(t.product_code),
      milk_mode: milkModeLabel(t.milk_mode),
      team: '',
      code: OWN_DAIRY_CC_CODE,
      name: '',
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
