/**
 * Shapes of the rows read by the report loaders, matching the columns each query selects.
 * Numeric columns can arrive as numbers or strings (PostgREST), so they are typed `Num` and read through Number().
 */
export type Num = number | string | null;
/** A joined table comes back as one object or a one-item list. */
export type Joined<T> = T | T[] | null;

export interface BmcOpeningRow { quantity_litres: Num; balance_date: string | null }
export interface ReceiptBmcRow {
  id: number | string; name: string; team_name: string | null; cc_code: Num; capacity_litres: Num;
  bmc_opening_balances: Joined<BmcOpeningRow>;
}
export interface ReceiptHistoryRow { bmc_id: number | string; receipt_date: string; am_litres: Num; pm_litres: Num; loaded_litres: Num; opening_litres: Num }
export interface PortalShiftRow { bmc_id: number | string; collection_date: string; shift: string; litres: Num }
export interface ReceiptLoadingRow { id: number | string; bmc_id: number | string; quantity_litres: Num; tanker_trips: Joined<{ trip_date: string; dairy_unit_id: number | string; status: string }> }

export interface DmrHistoryRow { period_from: string; period_to: string; bmc_code: Num; qty: Num; fat_lit: Num; snf_lit: Num }
export interface PortalEntryRow { id: number | string; litres: Num; avg_fat: Num; avg_snf: Num; bmcs: Joined<{ cc_code: Num }> }

export interface AckStageRow { trip_id: number | string; stage_key: string; done_at: string }
export interface AckNearRow { trip_id: number | string; tanker_trips: Joined<{ dairy_unit_id: number | string; status: string }> }
export interface AckTripRow { id: number | string; qc_status: string | null; direct_dispatch?: boolean | null }
export interface MilkAckHistoryRow {
  ack_date: string; seq: Num; shift: string; kind: string; route: string; milk_type: string; team: string;
  bmc_code: Num; bmc_name: string; dest: string; tanker: string; inv_no: string; qty_litres: Num; fat_pct: Num; snf_pct: Num;
  ack_litres: Num; ack_fat_pct: Num; ack_snf_pct: Num;
}
export interface DestRef { code: string | null }
export interface AckLoadingRow {
  id: number | string; trip_id: number | string; bmc_id: number | string; dc_number: string | null; advice_no: string | null;
  shift: string | null; milk_type: string | null; quantity_litres: Num; fat_pct: Num; snf_pct: Num;
  bmcs: Joined<{ name: string; team_name: string | null; kind: string | null; cc_code: Num; route_name: string | null }>;
  tanker_trips: Joined<{
    trip_date: string; route_name: string | null; milk_mode?: string | null; dairy_unit_id: number | string; status: string;
    dairy_destinations: Joined<DestRef>;
    tankers: Joined<{ vehicle_number: string | null; route_name: string | null; dairy_destinations: Joined<DestRef> }>;
  }>;
}
