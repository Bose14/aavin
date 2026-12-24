/** Reads and saves the whole despatch note of one trip for the admin's Edit / Modify form. */
import { supabase } from '../supabase';
import { planDispatchEdit, type LoadingRecord } from './dispatchEdit';
import { planReceipt, planReceiptLines, receiptTimeDiff, type ReceiptBody, type ReceiptLineInput } from './receiptEntry';
import { r2, milkMode } from './common';
import {
  CorrectionError, assertCellsOnTanker, findTanker, istTimestamp, milkTypeToLabel, resolveDestinationId, updateStageData,
  type LegacyTripRow,
} from './tripStore';
import type { StageRecordItem } from './tankerJourney';

/** A trip can collect more BMC notes than one typed note carries (each BMC sends its own). */
const MAX_LINES = 12;

async function loadingsOf(tripId: string): Promise<LoadingRecord[]> {
  const { data, error } = await supabase.from('trip_loadings').select('*').eq('trip_id', tripId).order('dispatch_at').order('id');
  if (error) throw new Error(error.message);
  return (data ?? []) as LoadingRecord[];
}

async function tripRecord(dairyUnitId: string, tripId: string) {
  const { data, error } = await supabase.from('tanker_trips')
    .select('id, tanker_id, cells, capacity_litres, status, trip_date, route_name, driver_name, driver_phone, destination_id, milk_mode, entered_at, exited_at')
    .eq('id', tripId).eq('dairy_unit_id', dairyUnitId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new CorrectionError('Tanker trip not found');
  return data;
}

const istParts = (iso: string) => {
  const s = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
};

const arrivalData = (stages: StageRecordItem[]) =>
  stages.find((s) => s.stage_name === 'vehicle_entered')?.stage_data as Record<string, unknown> | undefined;

/** What the edit form is filled with. */
export async function readDispatchForm(dairyUnitId: string, row: LegacyTripRow, stages: StageRecordItem[]) {
  const trip = await tripRecord(dairyUnitId, String(row.id));
  const rows = await loadingsOf(String(row.id));
  const first = rows[0];
  const arrival = arrivalData(stages);
  const entered = arrival && trip.entered_at ? istParts(trip.entered_at) : null;
  const lines = new Map<string, { bmc_id: string; dc_number: string; advice_no: string; cells: object[] }>();
  for (const l of rows) {
    const key = `${l.bmc_id}|${l.dc_number}`;
    const line = lines.get(key) ?? { bmc_id: String(l.bmc_id), dc_number: l.dc_number, advice_no: l.advice_no ?? '', cells: [] };
    line.cells.push({
      cell_key: l.cell_key, quantity_litres: Number(l.quantity_litres), fat_pct: l.fat_pct, snf_pct: l.snf_pct,
      temperature: l.temperature, cob: l.cob, manhole_seal_no: l.cell_seal_no, valve_seal_no: l.valve_seal_no,
    });
    lines.set(key, line);
  }
  return {
    tanker_number: row.tanker_number as string,
    cells: trip.cells,
    capacity_litres: Number(trip.capacity_litres),
    route_name: trip.route_name ?? '',
    driver_name: trip.driver_name ?? '',
    driver_phone: trip.driver_phone ?? '',
    dispatch_date: String(trip.trip_date).slice(0, 10),
    dispatch_time: first?.dispatch_time_text ?? '',
    has_arrival: !!arrival,
    entry_date: entered?.date ?? '',
    entry_time: entered?.time ?? '',
    outlet_seal_no: first?.outlet_seal_no ?? '',
    milk_type: milkTypeToLabel(first?.milk_type),
    vehicle_status: String(arrival?.vehicle_status ?? ''),
    delay_reason: String(arrival?.delay_reason ?? ''),
    destination_id: trip.destination_id != null ? String(trip.destination_id) : '',
    milk_mode: trip.milk_mode ?? '',
    lines: [...lines.values()],
  };
}

export type DispatchEditBody = ReceiptBody & { destination_id?: unknown; milk_mode?: unknown; unchanged?: unknown };

/**
 * Validates the edited note and writes it over the trip. Everything is checked before the first write; the
 * loading rows are written first and the removed ones dropped after, so a failure never loses a line.
 */
export async function saveDispatchEdit(input: {
  dairyUnitId: string;
  row: LegacyTripRow;
  stages: StageRecordItem[];
  body: DispatchEditBody;
  userId: string | null;
}) {
  const { dairyUnitId, row, stages, body, userId } = input;
  const tripId = String(row.id);
  const trip = await tripRecord(dairyUnitId, tripId);
  const existing = await loadingsOf(tripId);
  const arrival = arrivalData(stages);

  const rawLines = (Array.isArray(body.lines) ? body.lines : []) as ReceiptLineInput[];
  const linePlan = planReceiptLines(rawLines, { maxLines: MAX_LINES });
  if (linePlan.error || !linePlan.lines) throw new CorrectionError(linePlan.error ?? 'Invalid BMC lines');
  // the header is checked by the same rules as a new note (the lines were checked above)
  const header = planReceipt(
    { ...body, dc_number: body.dc_number || linePlan.lines[0].dc_number, lines: [rawLines[0]] },
    { arrival: !!arrival },
  );
  const plan = header.plan;
  if (header.error || !plan) throw new CorrectionError(header.error ?? 'Invalid despatch note');

  // the tanker and its cells: the trip keeps its own cells unless another tanker is chosen
  let tankerId = String(trip.tanker_id);
  let cells = trip.cells as Array<{ cell_key: 'FC' | 'MC' | 'BC'; capacity_litres: number }>;
  let capacity = Number(trip.capacity_litres);
  const sameVehicle = plan.tanker_number.replace(/[^A-Z0-9]/g, '') === String(row.tanker_number).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!sameVehicle) {
    const tanker = await findTanker(dairyUnitId, plan.tanker_number);
    if (!tanker) throw new CorrectionError(`Tanker ${plan.tanker_number} is not registered for this dairy unit`);
    if (!trip.exited_at) {
      const { data: open, error } = await supabase.from('tanker_trips').select('id')
        .eq('tanker_id', tanker.id).is('exited_at', null).neq('status', 'cancelled').neq('id', tripId).limit(1);
      if (error) throw new Error(error.message);
      if (open && open.length > 0) throw new CorrectionError(`Tanker ${tanker.vehicle_number} already has a trip in progress at the dairy`);
    }
    tankerId = String(tanker.id);
    cells = tanker.cells as typeof cells;
    capacity = cells.reduce((s, c) => s + Number(c.capacity_litres || 0), 0);
  }
  assertCellsOnTanker(cells, linePlan.lines.flatMap((l) => l.loadings.map((x) => x.cell_key)), plan.tanker_number);
  if (capacity > 0 && linePlan.total_litres! > capacity) {
    throw new CorrectionError(`The note carries ${linePlan.total_litres} L, more than the tanker capacity of ${capacity} L`);
  }

  const bmcIds = [...new Set(linePlan.lines.map((l) => l.bmc_id))];
  const { data: bmcs, error: bmcErr } = await supabase.from('bmcs').select('id').eq('dairy_unit_id', dairyUnitId).in('id', bmcIds);
  if (bmcErr) throw new Error(bmcErr.message);
  if ((bmcs ?? []).length !== bmcIds.length) throw new CorrectionError('A selected BMC does not belong to this dairy unit');

  // a DC number is unique across the tankers of the dairy unit
  const dcs = [...new Set(linePlan.lines.map((l) => l.dc_number ?? plan.dc_number))];
  const { data: clash, error: dcErr } = await supabase.from('trip_loadings')
    .select('dc_number, tanker_trips!inner(dairy_unit_id, status)')
    .in('dc_number', dcs).neq('trip_id', tripId)
    .eq('tanker_trips.dairy_unit_id', dairyUnitId).neq('tanker_trips.status', 'cancelled').limit(1);
  if (dcErr) throw new Error(dcErr.message);
  if (clash && clash.length > 0) throw new CorrectionError(`DC number ${clash[0].dc_number} is already recorded`);

  const destinationId = await resolveDestinationId(dairyUnitId, body.destination_id as string | null);

  // header fields the admin did not touch stay as each BMC recorded them
  const unchanged = new Set(Array.isArray(body.unchanged) ? body.unchanged.map(String) : []);
  const dateChanged = plan.dispatch_date !== String(trip.trip_date).slice(0, 10);
  const { rows, removedIds } = planDispatchEdit({
    tripId,
    existing,
    lines: linePlan.lines,
    userId,
    timestamp: istTimestamp,
    header: {
      dcNumber: plan.dc_number,
      ...(unchanged.has('outlet_seal_no') ? {} : { outletSealNo: plan.outlet_seal_no }),
      ...(unchanged.has('milk_type') || !plan.milk_type ? {} : { milkType: plan.milk_type }),
      ...(unchanged.has('dispatch_time') ? {} : { dispatchTimeText: plan.dispatch_time || null }),
      ...(dateChanged ? { dispatchDate: plan.dispatch_date } : {}),
    },
  });

  const { error: upErr } = await supabase.from('trip_loadings').upsert(rows, { onConflict: 'trip_id,bmc_id,dc_number,cell_key' });
  if (upErr) throw new Error(upErr.message);
  if (removedIds.length > 0) {
    const { error: delErr } = await supabase.from('trip_loadings').delete().eq('trip_id', tripId).in('id', removedIds);
    if (delErr) throw new Error(delErr.message);
  }

  const total = r2(rows.reduce((s, x) => s + Number(x.quantity_litres), 0));
  const { error: tripErr } = await supabase.from('tanker_trips').update({
    tanker_id: tankerId,
    cells,
    capacity_litres: capacity,
    loaded_litres: total,
    trip_date: plan.dispatch_date,
    route_name: plan.route_name,
    driver_name: plan.driver_name,
    driver_phone: plan.driver_phone,
    ...(destinationId ? { destination_id: destinationId } : {}),
    ...(milkMode(body.milk_mode) ? { milk_mode: milkMode(body.milk_mode) } : {}),
    ...(arrival ? { entered_at: istTimestamp(plan.entry_date, plan.entry_time) } : {}),
  }).eq('id', tripId).eq('dairy_unit_id', dairyUnitId);
  if (tripErr) throw new Error(tripErr.message);

  if (arrival) {
    const dispatchTime = rows[0]?.dispatch_time_text ?? '';
    await updateStageData(tripId, 'vehicle_entered', {
      doneAt: istTimestamp(plan.entry_date, plan.entry_time),
      data: {
        ...arrival,
        tanker_number: plan.tanker_number,
        driver_name: plan.driver_name,
        driver_phone: plan.driver_phone,
        entry_date: plan.entry_date,
        entry_time: plan.entry_time,
        dispatch_date: plan.dispatch_date,
        dispatch_time: dispatchTime,
        time_diff: dispatchTime ? receiptTimeDiff(plan.dispatch_date, dispatchTime, plan.entry_date, plan.entry_time) : null,
        vehicle_status: plan.vehicle_status,
        delay_reason: plan.delay_reason,
        dc_number: dcs.join(', '),
        outlet_seal_no: rows[0]?.outlet_seal_no ?? null,
        seal_number: rows[0]?.outlet_seal_no ?? null,
      },
    }, dairyUnitId);
  }

  return { before: existing, after: rows, total };
}
