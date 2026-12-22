/**
 * Admin correction of a whole despatch note: every BMC line and compartment of a trip is replaced by what
 * the edited form shows. Pure: works out the loading rows to write and the ones that are no longer on the note.
 */
import type { ReceiptLine } from './receiptEntry';

/** A stored trip_loadings row. */
export interface LoadingRecord {
  id: number | string;
  bmc_id: number | string;
  cell_key: string;
  dc_number: string;
  advice_no: string | null;
  outlet_seal_no: string | null;
  cell_seal_no: string | null;
  valve_seal_no: string | null;
  shift: string | null;
  milk_type: string;
  quantity_litres: number | string;
  fat_pct: number | string | null;
  snf_pct: number | string | null;
  temperature: number | string | null;
  cob: string | null;
  dispatch_time_text: string | null;
  dispatch_at: string;
  client_request_id: string | null;
  created_by: number | string | null;
}

export type LoadingWrite = Omit<LoadingRecord, 'id'> & { trip_id: string };

/** Values of the note's header. A field left as undefined keeps what each loading row already has. */
export interface NoteHeader {
  dcNumber: string;
  outletSealNo?: string;
  milkType?: string;
  dispatchTimeText?: string | null;
  dispatchDate?: string;
}

const rowKey = (bmc: unknown, dc: unknown, cell: unknown) => `${String(bmc)}|${String(dc)}|${String(cell)}`;

/** Date (IST) of a stored timestamp. */
const istDate = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

export function planDispatchEdit(input: {
  tripId: string;
  existing: LoadingRecord[];
  lines: ReceiptLine[];
  header: NoteHeader;
  userId: string | null;
  timestamp: (date: string, time: string | null) => string;
}): { rows: LoadingWrite[]; removedIds: Array<number | string> } {
  const { tripId, existing, lines, header, userId, timestamp } = input;
  const first = existing[0];
  const exact = new Map(existing.map((r) => [rowKey(r.bmc_id, r.dc_number, r.cell_key), r]));
  const wanted = lines.flatMap((line) => line.loadings.map((cell) => ({ line, cell, dc: line.dc_number ?? header.dcNumber })));
  const wantedKeys = new Set(wanted.map((w) => rowKey(w.line.bmc_id, w.dc, w.cell.cell_key)));
  // a changed DC number moves a row: it keeps its history (when it left, who typed it)
  const moved = existing.filter((r) => !wantedKeys.has(rowKey(r.bmc_id, r.dc_number, r.cell_key)));

  const rows = wanted.map(({ line, cell, dc }): LoadingWrite => {
    const key = rowKey(line.bmc_id, dc, cell.cell_key);
    const old = exact.get(key) ?? moved.find((r) => String(r.bmc_id) === String(line.bmc_id) && r.cell_key === cell.cell_key);
    const like = old ?? existing.find((r) => String(r.bmc_id) === String(line.bmc_id)) ?? first;
    const time = header.dispatchTimeText !== undefined ? header.dispatchTimeText : like?.dispatch_time_text ?? null;
    const moment = header.dispatchTimeText === undefined && header.dispatchDate === undefined && like
      ? like.dispatch_at
      : timestamp(header.dispatchDate ?? istDate(like?.dispatch_at ?? new Date().toISOString()), time);
    return {
      trip_id: tripId,
      bmc_id: line.bmc_id,
      cell_key: cell.cell_key,
      dc_number: dc,
      advice_no: line.advice_no,
      outlet_seal_no: header.outletSealNo ?? like?.outlet_seal_no ?? null,
      cell_seal_no: cell.manhole_seal_no,
      valve_seal_no: cell.valve_seal_no,
      shift: like?.shift ?? null,
      milk_type: header.milkType ?? like?.milk_type ?? 'RCM',
      quantity_litres: cell.quantity_litres,
      fat_pct: cell.fat_pct,
      snf_pct: cell.snf_pct,
      temperature: cell.temperature,
      cob: cell.cob,
      dispatch_time_text: time,
      dispatch_at: moment,
      client_request_id: like?.client_request_id ?? null,
      created_by: old ? old.created_by : userId,
    };
  });
  const removedIds = existing.filter((r) => !wantedKeys.has(rowKey(r.bmc_id, r.dc_number, r.cell_key))).map((r) => r.id);
  return { rows, removedIds };
}
