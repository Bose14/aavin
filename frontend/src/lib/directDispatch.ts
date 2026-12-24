/** A tanker sent straight from the BMCs to another union, as GET /transfers/bmc-direct returns it. */
export interface DirectLine { bmc_id: string; bmc_name: string; dc_number: string; cell_key: string; quantity_litres: number; fat_pct: number | null; snf_pct: number | null }
export interface DirectDispatch {
  id: number; trip_date: string; vehicle_number: string; destination: string; mode_of_milk: string; dc_numbers: string; bmcs: string;
  sent_qty: number; sent_fat_pct: number | null; sent_snf_pct: number | null;
  status: 'in_transit' | 'received' | 'rejected'; received_qty: number | null; received_fat_pct: number | null; received_snf_pct: number | null;
  receipt: {
    received_at: string | null; received_ref: string | null; received_gross_kg: number | null; received_tare_kg: number | null; remarks: string | null;
    cells: Array<{ bmc_id: string; dc_number: string; cell_key: string; quantity_litres: number; fat_pct: number; snf_pct: number }>;
  } | null;
  lines: DirectLine[];
}
