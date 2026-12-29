import { readDispatchForm, saveDispatchEdit, type DispatchEditBody } from '../lib/dispatchEditStore';
import { planCorrection } from '../lib/stageCorrection';
import { planReceipt, receiptTimeDiff } from '../lib/receiptEntry';
import type { ReceiptBody } from '../lib/receiptEntry';
import { Router } from 'express';
import * as XLSX from '../lib/spreadsheet';
import { requireRole } from '../middleware/requireRole';
import { authMiddleware } from '../middleware/auth';
import {
  getZoneSettings,
  listAuditLogs,
  writeAuditLog,
} from '../lib/settingsStore';
import {
  deriveTankerJourneyState,
  TANKER_STAGES,
  STAGE_COLORS,
} from '../lib/tankerJourney';
import type {
  TankerStageKey,
  TripStatus,
  TankerTripInput,
  StageRecordItem,
} from '../lib/tankerJourney';
import { formatDateDDMMYYYY } from '../lib/calculations';
import {
  DispatchError,
  computeStock,
  deleteTrip,
  dispatchToTanker,
  fetchTrip,
  fetchTrips,
  findTanker,
  listTankerAvailability,
  recordStage,
  saveTanker,
  createSimpleTanker,
  updateSimpleTanker,
  updateStageData,
  updateTrip,
  listDestinations,
  createDestination,
  CorrectionError,
  correctTripLoadings,
  correctDispatchQuality,
  assertCellsOnTanker,
  istTimestamp,
  receiveTankerNote,
  bmcDispatchNote,
  resolveDestinationId,
  setTripDestination,
  setTripMilkMode,
} from '../lib/tripStore';
import { getNextGatePassNo, peekNextGatePassNo } from '../lib/gatePassStore';
import { supabase } from '../supabase';
import { computeActiveUsersPerTeam } from '../lib/teamCounts';
import { syncTripAcknowledgements, litresFromNetWeight, tankerAverageForTrip } from '../lib/ack';
import { buildDispatchAckRows } from '../lib/tripDetails';
import { bmcFilter } from '../middleware/scope';
import { at } from '../lib/json';
import { fail } from '../lib/http';
import { autoCompleteQcForTrip } from '../lib/autoQc';
import { DateRangeError, dateRange, milkMode } from '../lib/common';

const router = Router();
router.use(authMiddleware);

function sendError(res: import('express').Response, err: unknown) {
  if (err instanceof DispatchError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof CorrectionError || err instanceof DateRangeError) {
    res.status(400).json({ error: err.message });
    return;
  }
  console.error('[tanker]', err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

/** Keep each BMC's acknowledged litres and fat/SNF in step with the trip; never blocks the plant. */
/**
 * Received litres follow the weighbridge: net weight (gross - tare) divided by the specific gravity of the QC
 * fat/SNF. Runs whenever a weight or the QC quality changes; until both weights are known the dispatched
 * litres stay as the placeholder. The unloading stage's litres are kept in step so every screen agrees.
 */
async function applyWeightBasedLitres(tripId: string, dairyUnitId: string): Promise<void> {
  try {
    const { data: t } = await supabase
      .from('tanker_trips')
      .select('net_weight_kg, received_fat_pct, received_snf_pct')
      .eq('id', tripId)
      .eq('dairy_unit_id', dairyUnitId)
      .maybeSingle();
    const net = t?.net_weight_kg != null ? Number(t.net_weight_kg) : 0;
    if (!t || !(net > 0)) return;
    const litres = litresFromNetWeight(
      net,
      t.received_fat_pct != null ? Number(t.received_fat_pct) : null,
      t.received_snf_pct != null ? Number(t.received_snf_pct) : null,
    );
    await updateTrip(tripId, { received_litres: litres }, dairyUnitId);
    const { data: st } = await supabase.from('trip_stages').select('data').eq('trip_id', tripId).eq('stage_key', 'unloaded').order('id', { ascending: false }).limit(1);
    const stageData = st?.[0]?.data as Record<string, unknown> | undefined;
    if (stageData) await updateStageData(tripId, 'unloaded', { data: { ...stageData, unloaded_litres: litres } }, dairyUnitId);
  } catch (e) {
    console.error('[ack] could not apply weight-based litres for trip', tripId, (e as Error).message);
  }
}

async function refreshAcknowledgements(tripId: string): Promise<void> {
  try {
    await syncTripAcknowledgements(tripId);
  } catch (e) {
    console.error('[ack] could not update acknowledgements for trip', tripId, (e as Error).message);
  }
}

function actorName(req: import('express').Request, fallback: string): string {
  return req.profile.full_name ?? req.user.email ?? fallback;
}

type Journey = ReturnType<typeof deriveTankerJourneyState>;

export interface EnrichedTankerRow {
  [key: string]: any;
  stages: Journey['timelineSteps'];
  journey: Journey;
  transit_loss_qty: number | null;
  transit_loss_pct: number | null;
  fat_diff: number | null;
  snf_diff: number | null;
  receipt_status: string;
  trip_status: TripStatus;
  stage_color: Journey['stageColor'];
  waiting_team: Journey['waitingTeam'];
  waiting_since_minutes: number;
  is_over_limit: boolean;
  auto_flags: Journey['autoFlags'];
  calculated: Journey['calculated'];
}

/** Adds the journey timeline, flags and transit-loss figures to a trip row. */
export function enrichTankerRow(row: Record<string, unknown>, stages?: StageRecordItem[], settings?: any): EnrichedTankerRow {
  const rowStageData: Record<string, any> =
    row.stage_data && typeof row.stage_data === 'object' ? (row.stage_data as Record<string, any>) : {};
  const compartments: any[] = Array.isArray(row.compartments) ? (row.compartments as any[]) : [];

  const stagesMap: Record<string, any> = {};
  if (Array.isArray(stages)) {
    for (const s of stages) {
      if (s.stage_name && s.stage_data && typeof s.stage_data === 'object') {
        stagesMap[s.stage_name] = s.stage_data;
      }
    }
  }

  const driverName = (row.driver_name as string) || null;
  const sealNumber = (row.seal_number as string) || null;
  const dcNumber = (row.dc_number as string) || null;
  const dispatchTime = (row.dispatch_time as string) || null;
  const destination = (row.destination as string) || 'Dairy';
  const dispatchFat = row.dispatch_fat_pct != null ? Number(row.dispatch_fat_pct) : null;
  const dispatchSnf = row.dispatch_snf_pct != null ? Number(row.dispatch_snf_pct) : null;
  const grossWeightKg = row.gross_weight_kg != null ? Number(row.gross_weight_kg) : null;
  const tareWeightKg = row.tare_weight_kg != null ? Number(row.tare_weight_kg) : null;
  const netWeightKg = row.net_weight_kg != null ? Number(row.net_weight_kg) : null;
  const receivedQty = row.received_qty != null ? Number(row.received_qty) : null;

  const tripInput: TankerTripInput = {
    id: String(row.id),
    date: String(row.date),
    tanker_number: String(row.tanker_number ?? ''),
    driver_name: driverName,
    seal_number: sealNumber,
    dispatch_time: dispatchTime,
    quantity_dispatched: Number(row.quantity_dispatched ?? 0),
    destination,
    dispatch_fat_pct: dispatchFat,
    dispatch_snf_pct: dispatchSnf,
    received_qty: receivedQty,
    receipt_time: (row.receipt_time as string) || null,
    received_fat_pct: row.received_fat_pct != null ? Number(row.received_fat_pct) : null,
    received_snf_pct: row.received_snf_pct != null ? Number(row.received_snf_pct) : null,
    gross_weight_kg: grossWeightKg,
    tare_weight_kg: tareWeightKg,
    net_weight_kg: netWeightKg,
    qc_status: (row.qc_status as string) || null,
    trip_status: (row.trip_status as TripStatus) || undefined,
    stage_data: {
      ...rowStageData,
      ...stagesMap,
      ...(driverName ? { driver_name: driverName } : {}),
      ...(sealNumber ? { seal_number: sealNumber } : {}),
      ...(dcNumber ? { dc_number: dcNumber } : {}),
      ...(dispatchTime ? { dispatch_time: dispatchTime } : {}),
      ...(compartments.length > 0 ? { compartments } : {}),
    },
    stages: stages || [],
    created_at: (row.created_at as string) || undefined,
    dc_number: dcNumber,
    compartments,
  };

  const journey = deriveTankerJourneyState(tripInput, settings);

  const transitLoss = journey.calculated.transit_loss_litres;
  const transitLossPct = journey.calculated.transit_loss_pct;
  const receivedFat = journey.calculated.received_litres != null && row.received_fat_pct != null
    ? Number(row.received_fat_pct)
    : null;
  const receivedSnf = journey.calculated.received_litres != null && row.received_snf_pct != null
    ? Number(row.received_snf_pct)
    : null;

  return {
    ...row,
    driver_name: driverName,
    seal_number: sealNumber,
    dispatch_time: dispatchTime,
    destination,
    dispatch_fat_pct: dispatchFat,
    dispatch_snf_pct: dispatchSnf,
    dc_number: dcNumber,
    compartments,
    gross_weight_kg: grossWeightKg,
    tare_weight_kg: tareWeightKg,
    net_weight_kg: netWeightKg,
    received_qty: receivedQty,
    stage_data: tripInput.stage_data,
    stages: journey.timelineSteps,
    journey,
    transit_loss_qty: transitLoss,
    transit_loss_pct: transitLossPct,
    fat_diff: dispatchFat != null && receivedFat != null ? +(receivedFat - dispatchFat).toFixed(2) : null,
    snf_diff: dispatchSnf != null && receivedSnf != null ? +(receivedSnf - dispatchSnf).toFixed(2) : null,
    receipt_status: journey.tripStatus === 'exited' ? 'received' : 'dispatched',
    trip_status: journey.tripStatus,
    stage_color: journey.stageColor,
    waiting_team: journey.waitingTeam,
    waiting_since_minutes: journey.waitingSinceMinutes,
    is_over_limit: journey.isOverLimit,
    auto_flags: journey.autoFlags,
    calculated: journey.calculated,
  };
}

/**
 * The trip as sent to the browser. The journey timeline already carries every stage, so the
 * repeated copies (a second `stages` list, full stage data inside each timeline step, compartments
 * in three more places, the QC cell tests stored under four names) are left out. The screens read
 * `compartments`, `stage_data.<stage>` and `journey.timelineSteps` (status, summary, first-step vehicle
 * and seal numbers), all of which stay.
 */
const QC_TEST_ALIASES = ['freshness_test', 'snf_adulteration_test', 'special_test', 'fat_adulteration_test'];

export function slimTankerForClient<T extends Record<string, any>>(row: T): T {
  const { stages: _stages, journey, stage_data, ...rest } = row;
  void _stages;

  const slimStageData: Record<string, any> = { ...(stage_data ?? {}) };
  delete slimStageData.compartments;
  if (Array.isArray(slimStageData.bmc_dispatches)) {
    slimStageData.bmc_dispatches = slimStageData.bmc_dispatches.map(({ compartments: _c, ...d }: Record<string, any>) => {
      void _c;
      return d;
    });
  }
  if (slimStageData.qc_completed && typeof slimStageData.qc_completed === 'object') {
    const qc = { ...slimStageData.qc_completed };
    for (const k of QC_TEST_ALIASES) delete qc[k];
    slimStageData.qc_completed = qc;
  }

  let slimJourney = journey;
  if (journey && typeof journey === 'object') {
    const { compartments: _jc, timelineSteps, ...jr } = journey as Record<string, any>;
    void _jc;
    slimJourney = {
      ...jr,
      timelineSteps: (timelineSteps ?? []).map((step: Record<string, any>) => {
        const { data, ...stepRest } = step;
        const keep: Record<string, unknown> = {};
        if (data?.tanker_number != null) keep.tanker_number = data.tanker_number;
        if (data?.seal_number != null) keep.seal_number = data.seal_number;
        return { ...stepRest, data: keep };
      }),
    };
  }
  return { ...rest, stage_data: slimStageData, journey: slimJourney } as unknown as T;
}

// GET /tanker/stock — available milk stock
router.get('/stock', async (req, res) => {
  try {
    const bmcId = bmcFilter(req, req.query.bmc_id as string | undefined);
    res.json(await computeStock(req.profile.dairy_unit_id, bmcId));
  } catch (err) {
    sendError(res, err);
  }
});

// GET /tanker/destinations — where this dairy unit sends milk (the dropdown on tanker registration and on the BMC dispatch form)
router.get('/destinations', requireRole('admin', 'gate', 'bmc'), async (req, res) => {
  try {
    res.json(await listDestinations(req.profile.dairy_unit_id));
  } catch (err) {
    sendError(res, err);
  }
});

// POST /tanker/destinations — add a destination ({ code, name }) to this dairy unit
router.post('/destinations', requireRole('admin'), async (req, res) => {
  try {
    res.status(201).json(await createDestination(req.profile.dairy_unit_id, (req.body ?? {}) as { code?: unknown; name?: unknown }));
  } catch (err) {
    sendError(res, err);
  }
});

// GET /tanker/registered — tankers of this dairy unit with live capacity and availability
router.get('/registered', async (req, res) => {
  try {
    res.json(await listTankerAvailability(req.profile.dairy_unit_id, undefined, bmcFilter(req)));
  } catch (err) {
    sendError(res, err);
  }
});

// GET /tanker/registered/:vehicleNumber — one tanker by vehicle number
router.get('/registered/:vehicleNumber', async (req, res) => {
  try {
    const found = (await listTankerAvailability(req.profile.dairy_unit_id, req.params.vehicleNumber))[0];
    if (!found) {
      res.status(404).json({ error: 'Tanker registration not found' });
      return;
    }
    res.json(found);
  } catch (err) {
    sendError(res, err);
  }
});

// PUT /tanker/registered/:id — edit a tanker (same fields as Create Tanker)
router.put('/registered/:id', requireRole('admin'), async (req, res) => {
  try {
    const b = req.body ?? {};
    const out = await updateSimpleTanker(req.profile.dairy_unit_id, String(req.params.id), {
      ownership_type: b.ownership_type ? String(b.ownership_type) : null,
      contractor_name: String(b.contractor_name ?? ''),
      from_date: String(b.from_date ?? ''),
      vehicle_type: b.vehicle_type ? String(b.vehicle_type) : null,
      vehicle_capacity_kg: Number(b.vehicle_capacity_kg),
      number_of_cells: Number(b.number_of_cells) as 1 | 2 | 3,
      supplier_name: String(b.supplier_name ?? ''),
      contract_period: b.contract_period ? String(b.contract_period) : null,
      destination_id: b.destination_id ? String(b.destination_id) : null,
    });
    res.json(out);
  } catch (err) {
    sendError(res, err);
  }
});

// POST /tanker/registration — register a tanker (or update the details of an existing one)
router.post('/registration', requireRole('admin'), async (req, res) => {
  try {
    const {
      vehicle_number,
      contractor_name,
      from_date,
      vehicle_type,
      number_of_cells,
      front_cell_capacity,
      middle_cell_capacity,
      back_cell_capacity,
      supplier_name,
      driver_name,
      driver_phone,
      route_name,
      route_bmc_ids,
      destination_id,
    } = req.body;

    if (!vehicle_number || !contractor_name || !supplier_name) {
      res.status(400).json({ error: 'Vehicle number, contractor name, and supplier name are required' });
      return;
    }
    if (!driver_name || !String(driver_name).trim()) {
      res.status(400).json({ error: 'Driver name is required' });
      return;
    }
    if (!route_name || !String(route_name).trim()) {
      res.status(400).json({ error: 'Route name is required' });
      return;
    }

    const saved = await saveTanker(req.profile.dairy_unit_id, {
      vehicle_number,
      contractor_name,
      from_date,
      vehicle_type,
      number_of_cells,
      front_cell_capacity,
      middle_cell_capacity,
      back_cell_capacity,
      supplier_name,
      driver_name,
      driver_phone,
      route_name,
      route_bmc_ids: Array.isArray(route_bmc_ids) ? route_bmc_ids : undefined,
      destination_id,
    });

    res.status(201).json(saved);
  } catch (err) {
    sendError(res, err);
  }
});

// POST /tanker/create — create a tanker (Admin dialog, or the small "+ Create tanker" link inside the dispatch forms for gate and BMC)
router.post('/create', requireRole('admin', 'gate', 'bmc'), async (req, res) => {
  try {
    const {
      vehicle_number,
      ownership_type,
      contractor_name,
      from_date,
      vehicle_type,
      vehicle_capacity_kg,
      number_of_cells,
      supplier_name,
      contract_period,
    } = req.body ?? {};

    if (!vehicle_number || !String(vehicle_number).trim()) {
      res.status(400).json({ error: 'Vehicle No is required' });
      return;
    }
    if (!contractor_name || !String(contractor_name).trim()) {
      res.status(400).json({ error: 'Contractor is required' });
      return;
    }
    if (!from_date || !String(from_date).trim()) {
      res.status(400).json({ error: 'From Date is required' });
      return;
    }
    const cap = Number(vehicle_capacity_kg);
    if (!Number.isFinite(cap) || cap <= 0) {
      res.status(400).json({ error: 'Vehicle Capacity(Kgs) is required' });
      return;
    }
    const cells = Number(number_of_cells);
    if (![1, 2, 3].includes(cells)) {
      res.status(400).json({ error: 'No.of Cells must be 1, 2, or 3' });
      return;
    }
    if (!supplier_name || !String(supplier_name).trim()) {
      res.status(400).json({ error: 'UNION is required' });
      return;
    }

    const created = await createSimpleTanker(req.profile.dairy_unit_id, {
      vehicle_number: String(vehicle_number),
      ownership_type: ownership_type ? String(ownership_type) : null,
      contractor_name: String(contractor_name),
      from_date: String(from_date),
      vehicle_type: vehicle_type ? String(vehicle_type) : null,
      vehicle_capacity_kg: cap,
      number_of_cells: cells as 1 | 2 | 3,
      supplier_name: String(supplier_name),
      contract_period: contract_period ? String(contract_period) : null,
      destination_id: req.body?.destination_id ? String(req.body.destination_id) : null,
    });

    res.status(201).json(created);
  } catch (err) {
    sendError(res, err);
  }
});

// GET /tanker/stats — Chip counts, waiting-too-long badges, and KPI summary
router.get('/stats', async (req, res) => {
  try {
    const { from, to, bmc_id } = req.query as Record<string, string>;
    const dairyUnitId = req.profile.dairy_unit_id;
    const [settings, teamUserCounts] = await Promise.all([
      getZoneSettings(dairyUnitId),
      computeActiveUsersPerTeam(dairyUnitId),
    ]);

    const { rows, stages: stageMap } = await fetchTrips({
      dairyUnitId,
      ...dateRange(from, to),
      bmcId: bmcFilter(req, bmc_id),
    });


    const enriched = rows.map((r) => {
      const tripId = String(r.id);
      const stages = (stageMap[tripId] ?? []) as StageRecordItem[];
      return enrichTankerRow(r, stages, settings);
    });

    // Stage chip counts
    const chips: Record<string, { count: number; delayedCount: number; label: string; color: string }> = {
      on_the_way: { count: 0, delayedCount: 0, label: 'On the way', color: STAGE_COLORS.on_the_way.dot },
      vehicle_entered: { count: 0, delayedCount: 0, label: 'Vehicle Entered', color: STAGE_COLORS.vehicle_entered.dot },
      gross_done: { count: 0, delayedCount: 0, label: 'Gross Done', color: STAGE_COLORS.gross_done.dot },
      qc_done: { count: 0, delayedCount: 0, label: 'QC Done', color: STAGE_COLORS.qc_done.dot },
      unloaded: { count: 0, delayedCount: 0, label: 'Unloaded', color: STAGE_COLORS.unloaded.dot },
      cip_done: { count: 0, delayedCount: 0, label: 'CIP Done', color: STAGE_COLORS.cip_done.dot },
      tare_done: { count: 0, delayedCount: 0, label: 'Tare Done', color: STAGE_COLORS.tare_done.dot },
      exited: { count: 0, delayedCount: 0, label: 'Exited', color: STAGE_COLORS.exited.dot },
      qc_rejected: { count: 0, delayedCount: 0, label: 'QC Rejected', color: STAGE_COLORS.qc_rejected.dot },
    };

    let waitingCount = 0;
    let processedCount = 0;
    let rejectedCount = 0;
    let inPlantCount = 0;
    let waitingTooLongCount = 0;
    let totalDispatchedLitres = 0;
    let totalReceivedLitres = 0;
    let qcRejectedLitres = 0;
    let turnaroundMinutesSum = 0;
    let turnaroundMinutesCount = 0;

    for (const item of enriched) {
      const status = item.journey.tripStatus;
      if (chips[status]) {
        chips[status].count++;
        if (item.journey.isOverLimit) {
          chips[status].delayedCount++;
        }
      }

      totalDispatchedLitres += Number(item.quantity_dispatched || 0);

      if (status === 'qc_rejected') {
        rejectedCount++;
        qcRejectedLitres += Number(item.quantity_dispatched || 0);
      } else if (status === 'exited') {
        processedCount++;
        if (item.calculated.received_litres != null) {
          totalReceivedLitres += item.calculated.received_litres;
        }
        if (item.calculated.total_turnaround_min != null) {
          turnaroundMinutesSum += item.calculated.total_turnaround_min;
          turnaroundMinutesCount++;
        }
      } else {
        waitingCount++;
      }

      if (status !== 'on_the_way' && status !== 'exited' && status !== 'qc_rejected') {
        inPlantCount++;
      }

      if (item.journey.isOverLimit) {
        waitingTooLongCount++;
      }
    }

    const totalDispatchedCount = enriched.length;
    const receivedAtDairyCount = totalDispatchedCount - chips.on_the_way.count;
    const totalTransitLossLitres = processedCount > 0 ? +(totalDispatchedLitres - totalReceivedLitres).toFixed(2) : 0;
    const totalTransitLossPct = totalDispatchedLitres > 0 ? +((totalTransitLossLitres / totalDispatchedLitres) * 100).toFixed(2) : 0;

    const warnPct = settings.transit_loss_warn_pct ?? 1.0;
    const dangerPct = settings.transit_loss_danger_pct ?? 2.0;
    let transitLossTone: 'green' | 'amber' | 'red' = 'green';
    if (totalTransitLossPct >= dangerPct) transitLossTone = 'red';
    else if (totalTransitLossPct >= warnPct) transitLossTone = 'amber';

    const avgTurnaroundMin = turnaroundMinutesCount > 0 ? Math.round(turnaroundMinutesSum / turnaroundMinutesCount) : null;

    res.json({
      chips,
      team_user_counts: teamUserCounts,
      tabs: {
        waiting: waitingCount,
        processed: processedCount,
        rejected: rejectedCount,
        all: totalDispatchedCount,
      },
      kpis: {
        total_dispatched_count: totalDispatchedCount,
        total_dispatched_litres: +totalDispatchedLitres.toFixed(2),
        received_at_dairy_count: receivedAtDairyCount,
        received_at_dairy_label: `${receivedAtDairyCount} of ${totalDispatchedCount} tankers`,
        in_plant_count: inPlantCount,
        waiting_too_long_count: waitingTooLongCount,
        qc_rejected_count: rejectedCount,
        qc_rejected_litres: +qcRejectedLitres.toFixed(2),
        transit_loss_litres: totalTransitLossLitres,
        transit_loss_pct: totalTransitLossPct,
        transit_loss_tone: transitLossTone,
        avg_turnaround_min: avgTurnaroundMin,
      },
      time_limits: settings.stage_time_limits_min,
    });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /tanker — List with filters, search, and journey derivation
router.get('/', async (req, res) => {
  try {
    const {
      from,
      to,
      bmc_id,
      stage,
      waiting_team,
      status, // 'waiting' | 'processed' | 'rejected' | 'all'
      delayed_only,
      search,
      sort_by,
      sort_order,
    } = req.query as Record<string, string>;

    const dairyUnitId = req.profile.dairy_unit_id;
    const settings = await getZoneSettings(dairyUnitId);

    const { rows, stages: stageMap } = await fetchTrips({
      dairyUnitId,
      ...dateRange(from, to),
      bmcId: bmcFilter(req, bmc_id),
    });


    let enriched = rows.map((r) => {
      const tripId = String(r.id);
      const stages = (stageMap[tripId] ?? []) as StageRecordItem[];
      return enrichTankerRow(r, stages, settings);
    });

    // 1. Stage filter (chip click)
    if (stage) {
      enriched = enriched.filter((r) => r.journey.tripStatus === stage);
    }

    // 2. Waiting team filter
    if (waiting_team) {
      const wt = waiting_team.toLowerCase();
      enriched = enriched.filter((r) => (r.journey.waitingTeam || '').toLowerCase() === wt);
    }

    // 3. Tab Status filter: waiting (default), processed, rejected, all
    if (status === 'waiting') {
      enriched = enriched.filter(
        (r) => r.journey.tripStatus !== 'exited' && r.journey.tripStatus !== 'qc_rejected',
      );
    } else if (status === 'processed') {
      enriched = enriched.filter((r) => r.journey.tripStatus === 'exited');
    } else if (status === 'rejected') {
      enriched = enriched.filter((r) => r.journey.tripStatus === 'qc_rejected');
    }

    // 4. Delayed only
    if (delayed_only === 'true') {
      enriched = enriched.filter((r) => r.journey.isOverLimit);
    }

    // 5. Search
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      enriched = enriched.filter((r) => {
        const tankerNo = String(r.tanker_number || '').toLowerCase();
        const sealNo = String(r.seal_number || '').toLowerCase();
        const driver = String(r.driver_name || '').toLowerCase();
        const dcNo = String(r.dc_number || at(r.stage_data, 'dc_number') || at(r.stage_data, 'vehicle_entered', 'dc_number') || '').toLowerCase();
        const gatePass = String(at(r.stage_data, 'gate_pass_number') || at(r.stage_data, 'vehicle_exit', 'gate_pass_number') || '').toLowerCase();
        const unitName = String(at(r.bmcs, 'name') || '').toLowerCase();
        return (
          tankerNo.includes(q) ||
          sealNo.includes(q) ||
          dcNo.includes(q) ||
          driver.includes(q) ||
          gatePass.includes(q) ||
          unitName.includes(q)
        );
      });
    }

    // 6. Sorting
    if (sort_by) {
      const isAsc = sort_order === 'asc';
      enriched.sort((a, b) => {
        let valA: any = a[sort_by];
        let valB: any = b[sort_by];

        if (sort_by === 'waiting_since') {
          valA = a.journey.waitingSinceMinutes;
          valB = b.journey.waitingSinceMinutes;
        } else if (sort_by === 'transit_loss') {
          valA = a.transit_loss_qty ?? -999999;
          valB = b.transit_loss_qty ?? -999999;
        } else if (sort_by === 'dispatched') {
          valA = Number(a.quantity_dispatched || 0);
          valB = Number(b.quantity_dispatched || 0);
        }

        if (valA < valB) return isAsc ? -1 : 1;
        if (valA > valB) return isAsc ? 1 : -1;
        return 0;
      });
    } else if (status === 'waiting') {
      // Default: sorted by longest wait first
      enriched.sort((a, b) => b.journey.waitingSinceMinutes - a.journey.waitingSinceMinutes);
    }

    res.json(enriched.map((e) => slimTankerForClient(e)));
  } catch (err) {
    sendError(res, err);
  }
});

// GET /tanker/next-gate-pass-no — Preview of the next gate pass number (registered before /:id so it is reachable)
router.get('/next-gate-pass-no', async (_req, res) => {
  try {
    const nextNo = await peekNextGatePassNo();
    res.json({ next_gate_pass_no: nextNo });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /tanker/:id — Detailed view with full timeline and audit logs
router.get('/:id', async (req, res) => {
  const dairyUnitId = req.profile.dairy_unit_id;

  try {
    const found = await fetchTrip(dairyUnitId, String(req.params.id), bmcFilter(req));
    if (!found) {
      res.status(404).json({ error: 'Tanker dispatch record not found' });
      return;
    }

    const [auditLogs, settings] = await Promise.all([
      listAuditLogs(dairyUnitId, undefined, found.row.id),
      getZoneSettings(dairyUnitId),
    ]);

    res.json({
      ...slimTankerForClient(enrichTankerRow(found.row, found.stages, settings)),
      audit_logs: auditLogs,
    });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /tanker/:id/dispatch-ack — dispatched vs acknowledged milk per BMC for one trip.
// A BMC only gets its own row; admins get every BMC on the tanker.
router.get('/:id/dispatch-ack', async (req, res) => {
  const dairyUnitId = req.profile.dairy_unit_id;
  try {
    const isBmc = req.profile.role === 'bmc';
    const found = await fetchTrip(dairyUnitId, String(req.params.id), isBmc ? req.profile.bmc_id : null);
    if (!found) {
      res.status(404).json({ error: 'Tanker dispatch record not found' });
      return;
    }
    const tripId = String(found.row.id);
    let lq = supabase.from('trip_loadings').select('bmc_id, dc_number, advice_no, cell_key, quantity_litres, fat_pct, snf_pct, milk_type').eq('trip_id', tripId);
    let aq = supabase.from('trip_acknowledgements').select('bmc_id, dc_number, ack_litres, ack_fat_pct, ack_snf_pct').eq('trip_id', tripId);
    if (isBmc) {
      lq = lq.eq('bmc_id', req.profile.bmc_id!);
      aq = aq.eq('bmc_id', req.profile.bmc_id!);
    }
    // trip row, loadings and acknowledgements do not depend on each other: one round trip instead of three
    const [{ data: loadings, error: lErr }, { data: acks, error: aErr }, { data: tripRow }] = await Promise.all([
      lq,
      aq,
      supabase.from('tanker_trips').select('tanker_id, driver_name, route_name').eq('id', tripId).eq('dairy_unit_id', dairyUnitId).maybeSingle(),
    ]);
    if (lErr) throw new Error(lErr.message);
    if (aErr) throw new Error(aErr.message);
    const ids = [...new Set((loadings ?? []).map((l) => String(l.bmc_id)))];
    // BMC names and the tanker's route are likewise independent
    const [{ data: bmcRows, error: bErr }, { data: tankerRow }] = await Promise.all([
      ids.length
        ? supabase.from('bmcs').select('id, name, bmc_code').in('id', ids)
        : Promise.resolve({ data: [] as { id: unknown; name: unknown; bmc_code: unknown }[], error: null }),
      tripRow?.tanker_id
        ? supabase.from('tankers').select('route_name, driver_name').eq('id', tripRow.tanker_id).maybeSingle()
        : Promise.resolve({ data: null as { route_name: string | null; driver_name: string | null } | null }),
    ]);
    if (bErr) throw new Error(bErr.message);
    const bmcs = new Map((bmcRows ?? []).map((b) => [String(b.id), { name: String(b.name), code: (b.bmc_code as string | null) ?? null }]));
    const stageData = (key: string) => (found.stages.find((st) => st.stage_name === key)?.stage_data ?? {}) as Record<string, any>;
    const qc = stageData('qc_completed');
    const unloaded = stageData('unloaded');
    const receivedQuality = Array.isArray(qc.received_quality) && qc.received_quality.length ? qc.received_quality : unloaded.received_quality;
    res.json({
      trip_id: tripId,
      gross_weight_kg: found.row.gross_weight_kg ?? null,
      tare_weight_kg: found.row.tare_weight_kg ?? null,
      net_weight_kg: found.row.net_weight_kg ?? null,
      silo: unloaded.silo_or_bay ?? unloaded.unloaded_to_silo ?? null,
      // the route chosen on this trip's dispatch form; the tanker's registered route only when the trip has none
      route_name: (tripRow?.route_name as string | null) || found.row.route_name || tankerRow?.route_name || null,
      // The driver recorded on this trip (editable) wins over the tanker's default driver.
      driver_name: (tripRow?.driver_name as string | null) || tankerRow?.driver_name || null,
      acknowledged: (acks ?? []).length > 0,
      rows: buildDispatchAckRows(loadings ?? [], acks ?? [], bmcs, receivedQuality),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /tanker — a BMC loads milk onto a tanker (starts the tanker's trip, or adds to the open one)
router.post('/', requireRole('admin', 'gate'), async (req, res) => {
  try {
    const body = req.body as Record<string, any>;
    const { date, tanker_number, seal_number, dispatch_time, destination: _destination } = body;
    void _destination;
    const compartments: any[] = Array.isArray(body.compartments) ? body.compartments : [];

    let computedQty = Number(body.quantity_dispatched || 0);
    if ((!computedQty || computedQty <= 0) && compartments.length > 0) {
      computedQty = compartments.reduce((sum: number, c: any) => sum + Number(c.quantity_litres || 0), 0);
    }
    if (!date || !tanker_number || !computedQty || Number(computedQty) <= 0) {
      res.status(400).json({ error: 'date, tanker_number and positive quantity_dispatched (or compartment quantities) required' });
      return;
    }
    const dcNo = String(body.dc_number || body.dc_no || '').trim();
    if (!dcNo) {
      res.status(400).json({ error: 'dc_number is required' });
      return;
    }

    const bmcId = bmcFilter(req, body.bmc_id);
    if (!bmcId) {
      res.status(400).json({ error: 'bmc_id required' });
      return;
    }

    const dairyUnitId = req.profile.dairy_unit_id;
    const tanker = await findTanker(dairyUnitId, String(tanker_number));
    if (!tanker) {
      res.status(404).json({ error: `Tanker ${String(tanker_number).toUpperCase()} is not registered for this dairy unit` });
      return;
    }

    const cellKeys = tanker.cells.map((c) => c.cell_key);
    const loadings = (compartments.length > 0
      ? compartments.map((c: any, idx: number) => ({
          cell_key: String(c.cell_key || cellKeys[Number(c.compartment_no ? c.compartment_no - 1 : idx)] || ''),
          quantity_litres: Number(c.quantity_litres || 0),
          fat_pct: c.fat_pct != null && c.fat_pct !== '' ? Number(c.fat_pct) : null,
          snf_pct: c.snf_pct != null && c.snf_pct !== '' ? Number(c.snf_pct) : null,
          temperature: c.temperature != null && c.temperature !== '' ? Number(c.temperature) : null,
          milk_type: c.milk_type || null,
          seal_number: c.seal_number || null,
        }))
      : [
          {
            cell_key: cellKeys[0],
            quantity_litres: Number(computedQty),
            fat_pct: body.dispatch_fat_pct != null && body.dispatch_fat_pct !== '' ? Number(body.dispatch_fat_pct) : null,
            snf_pct: body.dispatch_snf_pct != null && body.dispatch_snf_pct !== '' ? Number(body.dispatch_snf_pct) : null,
            temperature: null,
            milk_type: null,
            seal_number: null,
          },
        ]
    ).filter((l) => l.quantity_litres > 0);

    if (loadings.length === 0 || loadings.some((l) => !l.cell_key)) {
      res.status(400).json({ error: 'Each compartment needs a cell and a positive quantity' });
      return;
    }

    assertCellsOnTanker(tanker.cells, loadings.map((l) => l.cell_key), tanker.vehicle_number);
    const tripId = await dispatchToTanker({
      tankerId: tanker.id,
      bmcId: String(bmcId),
      dcNumber: dcNo.toUpperCase(),
      outletSealNo: seal_number ? String(seal_number).trim().toUpperCase() : null,
      // the driver comes from the tanker's registration
      driverName: tanker.driver_name,
      driverPhone: tanker.driver_phone,
      dispatchTimeText: dispatch_time ? String(dispatch_time) : null,
      tripDate: String(date).slice(0, 10),
      userId: req.profile.id,
      clientRequestId: body.client_request_id ? String(body.client_request_id) : null,
      loadings,
    });

    await writeAuditLog({
      dairy_unit_id: dairyUnitId,
      bmc_id: String(bmcId),
      entity_type: 'tanker_dispatch',
      entity_id: tripId,
      action: 'create',
      changes: {
        date,
        tanker_number: tanker.vehicle_number,
        quantity_dispatched: +Number(computedQty).toFixed(2),
        dc_number: dcNo,
        driver_name: tanker.driver_name,
        seal_number: seal_number || null,
      },
      actor_id: req.user.id,
      actor_name: actorName(req, 'Staff'),
    });

    const settings = await getZoneSettings(dairyUnitId);
    const found = await fetchTrip(dairyUnitId, tripId);
    res.status(201).json(slimTankerForClient(enrichTankerRow(found!.row, found!.stages, settings)));
  } catch (err) {
    sendError(res, err);
  }
});

// POST /tanker/receipt — the gate (or admin) types in a BMC's despatch note on arrival: creates the trip, every BMC
// line with its cells, and the gate entry in one go
/** The route of a trip defaults to the name of its first BMC. */
async function firstBmcName(bmcId: string | number | null | undefined): Promise<string | null> {
  if (bmcId == null) return null;
  const { data } = await supabase.from('bmcs').select('name').eq('id', bmcId).maybeSingle();
  return data?.name ? String(data.name) : null;
}

router.post('/receipt', requireRole('admin', 'gate'), async (req, res) => {
  try {
    const { error, plan } = planReceipt((req.body ?? {}) as ReceiptBody);
    if (error || !plan) {
      res.status(400).json({ error });
      return;
    }
    const dairyUnitId = req.profile.dairy_unit_id;
    const tanker = await findTanker(dairyUnitId, plan.tanker_number);
    if (!tanker) {
      res.status(404).json({ error: `Tanker ${plan.tanker_number} is not registered for this dairy unit` });
      return;
    }
    assertCellsOnTanker(tanker.cells, plan.lines.flatMap((l) => l.loadings.map((x) => x.cell_key)), tanker.vehicle_number);
    const destinationId = await resolveDestinationId(dairyUnitId, req.body?.destination_id);
    const userName = actorName(req, 'Staff');
    const tripId = await receiveTankerNote({
      tankerId: tanker.id,
      dcNumber: plan.dc_number,
      routeName: plan.route_name || (await firstBmcName(plan.lines[0]?.bmc_id)) || null,
      driverName: plan.driver_name,
      driverPhone: plan.driver_phone,
      tripDate: plan.dispatch_date,
      dispatchTimeText: plan.dispatch_time || null,
      enteredAt: istTimestamp(plan.entry_date, plan.entry_time),
      outletSealNo: plan.outlet_seal_no,
      milkType: plan.milk_type,
      lines: plan.lines,
      stageData: {
        tanker_number: tanker.vehicle_number,
        driver_name: plan.driver_name,
        driver_phone: plan.driver_phone,
        entry_date: plan.entry_date,
        entry_time: plan.entry_time,
        dispatch_date: plan.dispatch_date,
        dispatch_time: plan.dispatch_time,
        time_diff: plan.dispatch_time ? receiptTimeDiff(plan.dispatch_date, plan.dispatch_time, plan.entry_date, plan.entry_time) : null,
        vehicle_status: plan.vehicle_status,
        delay_reason: plan.delay_reason,
        dc_number: plan.dc_number,
        outlet_seal_no: plan.outlet_seal_no,
        receiving_dairy: 'NAMAKKAL DAIRY',
        seal_verified: true,
      },
      userId: req.profile.id,
      userName,
      clientRequestId: req.body?.client_request_id ? String(req.body.client_request_id) : null,
    });
    await setTripDestination(dairyUnitId, tripId, destinationId);
    await setTripMilkMode(dairyUnitId, tripId, milkMode(req.body?.milk_mode));

    await writeAuditLog({
      dairy_unit_id: dairyUnitId,
      entity_type: 'tanker_receipt',
      entity_id: tripId,
      action: 'create',
      changes: {
        dc_number: plan.dc_number,
        tanker_number: tanker.vehicle_number,
        total_litres: plan.total_litres,
        bmcs: plan.lines.map((l) => ({ bmc_id: l.bmc_id, advice_no: l.advice_no })),
      },
      actor_id: req.user.id,
      actor_name: userName,
    });

    const settings = await getZoneSettings(dairyUnitId);
    const found = await fetchTrip(dairyUnitId, tripId);
    res.status(201).json(slimTankerForClient(enrichTankerRow(found!.row, found!.stages, settings)));
  } catch (err) {
    sendError(res, err);
  }
});

// POST /tanker/bmc-dispatch — a BMC types its own despatch note. The first BMC on a tanker starts the trip (on the
// way); BMCs loading the same tanker later add their lines. The gate then confirms the arrival.
router.post('/bmc-dispatch', requireRole('bmc'), async (req, res) => {
  try {
    const bmcId = req.profile.bmc_id;
    if (!bmcId) { res.status(400).json({ error: 'Your login is not linked to a BMC' }); return; }
    const b = (req.body ?? {}) as Record<string, any>;
    const { error, plan } = planReceipt(
      { ...b, lines: [{ bmc_id: bmcId, advice_no: b.advice_no, cells: b.cells }] } as ReceiptBody,
      { arrival: false },
    );
    if (error || !plan) { res.status(400).json({ error }); return; }
    const dairyUnitId = req.profile.dairy_unit_id;
    const tanker = await findTanker(dairyUnitId, plan.tanker_number);
    if (!tanker) { res.status(404).json({ error: `Tanker ${plan.tanker_number} is not registered for this dairy unit` }); return; }
    const line = plan.lines[0];
    assertCellsOnTanker(tanker.cells, line.loadings.map((x) => x.cell_key), tanker.vehicle_number);
    const destinationId = await resolveDestinationId(dairyUnitId, b.destination_id);
    const tripId = await bmcDispatchNote({
      tankerId: tanker.id,
      bmcId: String(bmcId),
      dcNumber: plan.dc_number,
      adviceNo: line.advice_no,
      routeName: plan.route_name || (await firstBmcName(bmcId)) || null,
      driverName: plan.driver_name,
      driverPhone: plan.driver_phone,
      tripDate: plan.dispatch_date,
      dispatchTimeText: plan.dispatch_time || null,
      outletSealNo: plan.outlet_seal_no,
      milkType: plan.milk_type,
      loadings: line.loadings,
      userId: req.profile.id,
      clientRequestId: b.client_request_id ? String(b.client_request_id) : null,
    });
    await setTripDestination(dairyUnitId, tripId, destinationId, true); // the first BMC on the tanker chooses it
    await setTripMilkMode(dairyUnitId, tripId, milkMode(b.milk_mode), true);
    await writeAuditLog({
      dairy_unit_id: dairyUnitId,
      bmc_id: String(bmcId),
      entity_type: 'tanker_dispatch',
      entity_id: tripId,
      action: 'create',
      changes: { dc_number: plan.dc_number, tanker_number: tanker.vehicle_number, total_litres: plan.total_litres, advice_no: line.advice_no },
      actor_id: req.user.id,
      actor_name: actorName(req, 'BMC'),
    });
    const settings = await getZoneSettings(dairyUnitId);
    const found = await fetchTrip(dairyUnitId, tripId);
    res.status(201).json(slimTankerForClient(enrichTankerRow(found!.row, found!.stages, settings)));
  } catch (err) {
    sendError(res, err);
  }
});

// POST /tanker/:id/gate-pass — Issue Gate Pass for tanker that completed CIP
router.post('/:id/gate-pass', async (req, res) => {
  try {
    const userRole = (req.profile.role || '').toLowerCase();
    if (userRole !== 'qc' && userRole !== 'admin') {
      res.status(403).json({ error: 'Only QC team or ADMIN can issue a Gate Pass' });
      return;
    }
    const idParam = String(req.params.id);
    const dairyUnitId = req.profile.dairy_unit_id;
    const found = await fetchTrip(dairyUnitId, idParam);
    if (!found) {
      res.status(404).json({ error: 'Tanker trip record not found' });
      return;
    }
    const trip = found.row;
    const stages = found.stages;
    const isQcRej = trip.qc_status === 'rejected' || at(trip.stage_data, 'qc_completed', 'qc_status') === 'rejected';
    const isCipUnsatisfied = trip.cip_status === 'unsatisfied' || at(trip.stage_data, 'cip_completed', 'cip_status') === 'unsatisfied';
    const cipDone = stages.some((s) => s.stage_name === 'cip_completed' && s.status === 'done') && !isCipUnsatisfied;

    if (!cipDone && !isQcRej) {
      res.status(400).json({ error: 'Cannot issue Gate Pass: CIP cleaning must be successfully completed first' });
      return;
    }
    if (!isQcRej && !stages.some((s) => s.stage_name === 'tare_weight')) {
      res.status(400).json({ error: 'Cannot issue Gate Pass: Tare Weight must be recorded first' });
      return;
    }

    const payload = req.body || {};
    const existingGp = ((trip.gate_pass as Record<string, any> | null) ?? at(trip.stage_data, 'gate_pass') ?? null) as { gate_pass_no?: string } | null;
    // A re-issued pass keeps its number; a new pass always takes the next number from the database sequence
    // (a number sent by the browser is ignored, so two users can never issue the same number).
    const gpNumber = existingGp?.gate_pass_no || (trip.gate_pass_no as string | null | undefined) || (await getNextGatePassNo());
    const nowIso = new Date().toISOString();
    const gatePassData = {
      gate_pass_no: String(gpNumber).padStart(6, '0'),
      gate_pass_number: String(gpNumber).padStart(6, '0'),
      date: payload.date || nowIso.slice(0, 10),
      time: payload.time || new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
      sl_no: payload.sl_no || '1)',
      item: payload.item || 'EMPTY TANKER',
      quantity: payload.quantity != null ? String(payload.quantity) : '1',
      purpose: payload.purpose || 'BMC ROUTE',
      whether_returnable: payload.whether_returnable || 'Returnable',
      to_whom_issued: payload.to_whom_issued || trip.driver_name || 'Driver',
      issued_by: payload.issued_by || 'Lab',
      vehicle_no: payload.vehicle_no || trip.tanker_number || '',
      issuing_officer: payload.issuing_officer || actorName(req, 'QC Officer'),
      security_officer: payload.security_officer || '',
      received_by: payload.received_by || trip.driver_name || '',
      remarks: payload.remarks || '',
      created_at: nowIso,
    };

    // Save as stage record 'gate_pass' if schema allows, otherwise attach to cip_completed stage in trip_stages
    let stageSaved = false;
    try {
      await recordStage({
        tripId: String(trip.id),
        stageKey: 'gate_pass' as any,
        team: 'qc',
        status: 'done',
        data: gatePassData,
        userId: req.profile.id,
        userName: actorName(req, 'QC Staff'),
        doneAt: nowIso,
      });
      stageSaved = true;
    } catch (stageErr: any) {
      console.warn('[gate-pass] recordStage fallback to cip_completed:', stageErr?.message || stageErr);
      try {
        const cipStage = stages.find((s) => s.stage_name === 'cip_completed');
        const prevData = (at(cipStage, 'stage_data') || at(cipStage, 'data') || {}) as Record<string, unknown>;
        const attached = await updateStageData(String(trip.id), 'cip_completed', {
          data: { ...prevData, gate_pass: gatePassData },
        }, req.profile.dairy_unit_id);
        stageSaved = attached != null;
      } catch (attachErr) {
        console.warn('[gate-pass] attaching to cip_completed stage failed:', attachErr);
      }
    }

    // Update trip row (safely stripped if remote columns gate_pass / gate_pass_no do not exist yet)
    let tripSaved = false;
    try {
      await updateTrip(String(trip.id), {
        gate_pass: gatePassData,
        gate_pass_no: gatePassData.gate_pass_no,
      }, req.profile.dairy_unit_id);
      tripSaved = true;
    } catch (updateErr) {
      console.warn('[gate-pass] updateTrip warning:', updateErr);
    }

    if (!stageSaved && !tripSaved) {
      fail(res, req, new Error(`gate pass ${gatePassData.gate_pass_no} for trip ${trip.id} was not saved`));
      return;
    }

    res.status(200).json({ success: true, gate_pass: gatePassData });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /tanker/:id/gate-pass — Fetch Gate Pass for a tanker
router.get('/:id/gate-pass', async (req, res) => {
  try {
    const idParam = String(req.params.id);
    const dairyUnitId = req.profile.dairy_unit_id;
    const found = await fetchTrip(dairyUnitId, idParam, bmcFilter(req));
    if (!found) {
      res.status(404).json({ error: 'Tanker trip record not found' });
      return;
    }
    const trip = found.row;
    const stageData = (trip.stage_data as Record<string, any>) || {};
    const gp =
      trip.gate_pass ||
      stageData.gate_pass ||
      at(stageData.cip_completed, 'gate_pass') ||
      null;
    res.json({ gate_pass: gp });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /tanker/:id/stages/:stageKey — Operator records stage completion
router.post('/:id/stages/:stageKey', async (req, res) => {
  try {
    await recordStageHandler(req, res);
  } catch (err) {
    sendError(res, err);
  }
});

async function recordStageHandler(req: import('express').Request, res: import('express').Response) {
  const idParam = String(req.params.id);
  const stageKey = req.params.stageKey as TankerStageKey;
  const userRole = (req.profile.role || '').toLowerCase();
  const dairyUnitId = req.profile.dairy_unit_id;

  const stageDef = TANKER_STAGES.find((s) => s.key === stageKey);
  if (!stageDef) {
    res.status(400).json({ error: `Invalid stage key: ${stageKey}` });
    return;
  }

  // 1. Enforce team permissions
  // Plant roles: GATE can do vehicle_entered, gross_weight, tare_weight, vehicle_exit
  // QC can do qc_completed, cip_completed
  // UNLOADING can do unloaded
  // ADMIN can do any stage
  const isAdmin = userRole === 'admin';
  if (!isAdmin) {
    if (stageDef.team.toLowerCase() !== userRole) {
      res.status(403).json({
        error: `Only ${stageDef.teamLabel.toUpperCase()} team or ADMIN can record ${stageDef.title}`,
      });
      return;
    }
  }

  // 2. Fetch existing trip and its stage history
  const found = await fetchTrip(dairyUnitId, idParam);
  if (!found) {
    res.status(404).json({ error: 'Tanker trip record not found' });
    return;
  }
  const trip = found.row;
  const id = String(trip.id);

  const existingStages = found.stages;
  const existingKeys = new Set(existingStages.map((s) => s.stage_name));
  const existingDoneKeys = new Set(
    existingStages.filter((s) => s.status === 'done').map((s) => s.stage_name)
  );
  const qcStage = existingStages.find((s) => s.stage_name === 'qc_completed');
  const isQcRejected = qcStage?.status === 'rejected';

  // Check current status and prevent re-recording completed stages or acting out of turn
  const settings = await getZoneSettings(dairyUnitId);
  const journey = deriveTankerJourneyState({
    id,
    date: String(trip.date),
    tanker_number: String(trip.tanker_number ?? ''),
    driver_name: (trip.driver_name as string) || null,
    seal_number: (trip.seal_number as string) || null,
    quantity_dispatched: Number(trip.quantity_dispatched || 0),
    trip_status: trip.trip_status as TripStatus,
    stage_data: (trip.stage_data as Record<string, unknown>) || {},
    stages: existingStages,
    created_at: (trip.created_at as string) || undefined,
  }, settings);

  if (journey.tripStatus === 'exited' || trip.stage_data?.vehicle_exit != null) {
    res.status(400).json({ error: 'This tanker journey is already fully completed and exited' });
    return;
  }

  // Only done (passing) stages block re-recording. If CIP was unsatisfied/rejected, allow re-recording.
  if (existingDoneKeys.has(stageKey)) {
    res.status(400).json({ error: `Stage ${stageDef.title} has already been completed for this tanker` });
    return;
  }

  if (!isAdmin && journey.currentStageKey !== stageKey && !(stageKey === 'cip_completed' && (trip.cip_status === 'unsatisfied' || trip.trip_status === 'cip_unsatisfied'))) {
    res.status(400).json({
      error: `Cannot record ${stageDef.title}: Trip is currently waiting for stage "${journey.currentStageTitle}" (${journey.currentStageKey})`,
      current_stage: journey.currentStageKey,
      current_waiting_team: journey.waitingTeam,
    });
    return;
  }

  // 3. Enforce strict sequencing
  switch (stageKey) {
    case 'vehicle_entered':
      break;
    case 'gross_weight':
      if (!existingKeys.has('vehicle_entered')) {
        res.status(400).json({ error: 'Cannot record Gross Weight before Vehicle Entered' });
        return;
      }
      break;
    case 'qc_completed':
      if (!existingKeys.has('gross_weight')) {
        res.status(400).json({ error: 'Cannot record QC before Gross Weight' });
        return;
      }
      break;
    case 'unloaded':
      if (!existingKeys.has('qc_completed')) {
        res.status(400).json({ error: 'Cannot record Unloaded before QC Completed' });
        return;
      }
      if (isQcRejected) {
        res.status(400).json({ error: 'Cannot unload tanker: QC has REJECTED this tanker' });
        return;
      }
      break;
    case 'tare_weight':
      if (isQcRejected) {
        // Skip unloaded, tare follows directly after QC rejection
        if (!existingKeys.has('qc_completed')) {
          res.status(400).json({ error: 'Cannot record Tare Weight before QC Completed' });
          return;
        }
      } else {
        if (!existingDoneKeys.has('cip_completed')) {
          res.status(400).json({ error: 'Cannot record Tare Weight before CIP cleaning has passed' });
          return;
        }
      }
      break;
    case 'cip_completed':
      if (isQcRejected) {
        if (!existingKeys.has('tare_weight')) {
          res.status(400).json({ error: 'Cannot record CIP Completed before Tare Weight for a rejected tanker' });
          return;
        }
      } else if (!existingKeys.has('unloaded')) {
        res.status(400).json({ error: 'Cannot record CIP Completed before Unloaded' });
        return;
      }
      break;
    case 'vehicle_exit': {
      const hasGatePass =
        (existingDoneKeys as Set<string>).has('gate_pass') ||
        Boolean(trip.gate_pass) ||
        Boolean(at(trip.stage_data, 'gate_pass'));
      if (!isQcRejected && !hasGatePass) {
        res.status(400).json({ error: 'Cannot record Vehicle Exit: Gate pass must be issued first after CIP cleaning' });
        return;
      }
      if (!existingDoneKeys.has('cip_completed') && !isQcRejected) {
        res.status(400).json({ error: 'Cannot record Vehicle Exit: CIP cleaning must be successfully passed (Satisfied) first' });
        return;
      }
      break;
    }
  }

  // 4. Extract and validate stage-specific payloads
  const payload = req.body || {};
  let stageStatus: 'done' | 'rejected' | 'skipped' = 'done';
  const stageData: Record<string, unknown> = { ...payload };

  const updateTripFields: Record<string, unknown> = {};

  if (stageKey === 'vehicle_entered') {
    const dcNo = payload.dc_number || payload.dc_no || trip.dc_number || at(trip.stage_data, 'dc_number') || null;
    const drvName = payload.driver_name || trip.driver_name || at(trip.stage_data, 'driver_name') || null;
    const drvPhone = payload.driver_phone || (trip as any).driver_phone || at(trip.stage_data, 'driver_phone') || null;
    const sealNo = payload.seal_number || trip.seal_number || at(trip.stage_data, 'seal_number') || null;

    stageData.tanker_number = trip.tanker_number;
    stageData.driver_name = drvName;
    stageData.driver_phone = drvPhone;
    stageData.seal_number = sealNo;
    stageData.dc_number = dcNo;
    stageData.entry_date = payload.entry_date || new Date().toISOString().slice(0, 10);
    stageData.entry_time = payload.entry_time || new Date().toISOString();
    stageData.entry_time_12h = payload.entry_time_12h || null;
    stageData.entry_ampm = payload.entry_ampm || null;
    stageData.dispatch_date = payload.dispatch_date || trip.date;
    stageData.dispatch_time = payload.dispatch_time || trip.dispatch_time;
    stageData.dispatch_ampm = payload.dispatch_ampm || null;
    stageData.time_difference = payload.time_difference || null;
    stageData.receiving_dairy = payload.receiving_dairy || 'NAMAKKAL DAIRY';
    if (payload.destination_id) {
      // The receiving dairy chosen on the vehicle entry form is the trip's destination
      const chosen = await resolveDestinationId(dairyUnitId, payload.destination_id as string);
      if (chosen) await setTripDestination(dairyUnitId, String(trip.id), chosen);
    }
    updateTripFields.trip_status = 'vehicle_entered';
    if (dcNo) updateTripFields.dc_number = dcNo;
    if (drvName) updateTripFields.driver_name = drvName;
    if (sealNo) updateTripFields.seal_number = sealNo;
  } else if (stageKey === 'gross_weight') {
    const grossKg = Number(payload.gross_weight_kg);
    if (!grossKg || grossKg <= 0) {
      res.status(400).json({ error: 'Valid gross_weight_kg is required' });
      return;
    }
    stageData.gross_weight_kg = grossKg;
    stageData.weighbridge_slip_no = payload.weighbridge_slip_no || null;
    if (payload.number_of_cells != null) stageData.number_of_cells = Number(payload.number_of_cells);
    if (payload.gross_date) stageData.gross_date = payload.gross_date;
    if (payload.entry_time) stageData.entry_time = payload.entry_time;
    if (payload.dispatch_quantity != null) stageData.dispatch_quantity = Number(payload.dispatch_quantity);
    if (payload.dispatch_quality) stageData.dispatch_quality = payload.dispatch_quality;
    if (payload.received_from) stageData.received_from = payload.received_from;
    if (payload.dc_number) stageData.dc_number = payload.dc_number;
    updateTripFields.gross_weight_kg = grossKg;
    updateTripFields.trip_status = 'gross_done';
  } else if (stageKey === 'qc_completed') {
    const isReject = payload.qc_status === 'rejected' || payload.accepted === false;
    if (isReject) {
      if (!payload.rejection_reason || !String(payload.rejection_reason).trim()) {
        res.status(400).json({ error: 'rejection_reason is mandatory when rejecting tanker' });
        return;
      }
      stageStatus = 'rejected';
      stageData.qc_status = 'rejected';
      stageData.rejection_reason = String(payload.rejection_reason).trim();
      updateTripFields.qc_status = 'rejected';
      updateTripFields.trip_status = 'qc_rejected';
    } else {
      let fat = payload.received_fat_pct != null ? Number(payload.received_fat_pct) : null;
      let snf = payload.received_snf_pct != null ? Number(payload.received_snf_pct) : null;

      // Calculate weighted averages from received_quality if provided
      if (Array.isArray(payload.received_quality) && payload.received_quality.length > 0) {
        let totalQty = 0;
        let sumFat = 0;
        let sumSnf = 0;
        for (const item of payload.received_quality) {
          const q = Number(item.qty) || 1;
          const f = Number(item.fat);
          const s = Number(item.snf);
          if (!isNaN(f) && !isNaN(s) && f > 0 && s > 0) {
            totalQty += q;
            sumFat += f * q;
            sumSnf += s * q;
          }
        }
        if (totalQty > 0) {
          if (fat == null) fat = Number((sumFat / totalQty).toFixed(2));
          if (snf == null) snf = Number((sumSnf / totalQty).toFixed(2));
        }
      }

      if (fat == null || snf == null) {
        res.status(400).json({ error: 'received_fat_pct and received_snf_pct required for QC approval' });
        return;
      }
      // The tanker's fat/SNF follow the BMC workings: each cell's result weighted by the litres loaded into that cell
      try {
        const avg = await tankerAverageForTrip(id, payload.received_quality, { fat, snf });
        if (avg) { fat = Number(avg.fat.toFixed(2)); snf = Number(avg.snf.toFixed(2)); }
      } catch (e) {
        console.error('[ack] could not work out the tanker average for trip', id, (e as Error).message);
      }
      stageStatus = 'done';
      stageData.qc_status = 'accepted';
      stageData.received_fat_pct = fat;
      stageData.received_snf_pct = snf;
      stageData.temperature = payload.temperature != null ? Number(payload.temperature) : null;
      updateTripFields.qc_status = 'accepted';
      updateTripFields.received_fat_pct = fat;
      updateTripFields.received_snf_pct = snf;
      updateTripFields.trip_status = 'qc_done';
    }
    if (payload.dispatch_quality) stageData.dispatch_quality = payload.dispatch_quality;
    if (payload.received_quality) stageData.received_quality = payload.received_quality;
    if (payload.qc_date) stageData.qc_date = payload.qc_date;
    if (payload.qc_time) stageData.qc_time = payload.qc_time;
    if (payload.test_types) stageData.test_types = payload.test_types;
    if (payload.manual_entry_reason) stageData.manual_entry_reason = payload.manual_entry_reason;
    if (payload.remarks) stageData.remarks = payload.remarks;
    if (payload.dc_number) stageData.dc_number = payload.dc_number;
    if (payload.received_from) stageData.received_from = payload.received_from;
    if (payload.test_categories) stageData.test_categories = payload.test_categories;
    if (payload.tests_completed) stageData.tests_completed = payload.tests_completed;
    if (payload.analyzer_readings && typeof payload.analyzer_readings === 'object') stageData.analyzer_readings = payload.analyzer_readings;
  } else if (stageKey === 'unloaded') {
    const litres = payload.unloaded_litres != null ? Number(payload.unloaded_litres) : Number(trip.quantity_dispatched);
    stageData.silo_or_bay = payload.silo_or_bay || payload.unloaded_to_silo || 'Main Bay';
    stageData.unloaded_litres = litres;
    if (payload.unloading_date) stageData.unloading_date = payload.unloading_date;
    if (payload.unloading_time) stageData.unloading_time = payload.unloading_time;
    if (payload.seal_number) stageData.seal_number = payload.seal_number;
    if (payload.unloaded_to_silo) stageData.unloaded_to_silo = payload.unloaded_to_silo;
    if (payload.unload_operator_name) stageData.unload_operator_name = payload.unload_operator_name;
    if (payload.line_number) stageData.line_number = payload.line_number;
    if (payload.gross_weight_kg) stageData.gross_weight_kg = payload.gross_weight_kg;
    if (payload.unloading_cells) stageData.unloading_cells = payload.unloading_cells;
    if (payload.dc_details) stageData.dc_details = payload.dc_details;
    if (payload.is_npd_transfer != null) stageData.is_npd_transfer = payload.is_npd_transfer;
    if (payload.received_quality) stageData.received_quality = payload.received_quality;
    if (payload.dc_number) stageData.dc_number = payload.dc_number;
    if (payload.received_from) stageData.received_from = payload.received_from;
    if (payload.dipstick_start_cm != null && payload.dipstick_start_cm !== '') stageData.dipstick_start_cm = Number(payload.dipstick_start_cm);
    if (payload.dipstick_end_cm != null && payload.dipstick_end_cm !== '') stageData.dipstick_end_cm = Number(payload.dipstick_end_cm);
    if (payload.flowmeter_reading != null && payload.flowmeter_reading !== '') stageData.flowmeter_reading = Number(payload.flowmeter_reading);
    if (payload.remarks) stageData.remarks = String(payload.remarks);
    updateTripFields.received_qty = litres;
    updateTripFields.trip_status = 'unloaded';
  } else if (stageKey === 'tare_weight') {
    const tareKg = Number(payload.tare_weight_kg);
    if (!tareKg || tareKg <= 0) {
      res.status(400).json({ error: 'Valid tare_weight_kg is required' });
      return;
    }
    const grossKg = Number(trip.gross_weight_kg || payload.gross_weight_kg || 0);
    if (grossKg > 0 && tareKg >= grossKg) {
      res.status(400).json({ error: `Tare weight (${tareKg} kg) must be less than gross weight (${grossKg} kg)` });
      return;
    }
    stageData.tare_weight_kg = tareKg;
    stageData.tare_slip_no = payload.tare_slip_no || null;
    if (payload.tare_date) stageData.tare_date = payload.tare_date;
    if (payload.tare_time) stageData.tare_time = payload.tare_time;
    const netKg = grossKg > 0 ? +(grossKg - tareKg).toFixed(2) : null;
    stageData.net_weight_kg = netKg;
    updateTripFields.tare_weight_kg = tareKg;
    updateTripFields.net_weight_kg = netKg;
    updateTripFields.trip_status = 'tare_done';
  } else if (stageKey === 'cip_completed') {
    const isUnsatisfied =
      payload.qc_inspection === 'UNSATISFIED' ||
      payload.qc_inspection === 'UNSATISFACTORY' ||
      payload.cip_status === 'fail' ||
      payload.cip_status === 'unsatisfied';

    if (isUnsatisfied) {
      stageStatus = 'rejected';
      stageData.cip_status = 'unsatisfied';
      stageData.qc_inspection = 'UNSATISFIED';
      updateTripFields.cip_status = 'unsatisfied';
      updateTripFields.trip_status = 'cip_unsatisfied';
    } else {
      stageStatus = 'done';
      stageData.cip_status = 'pass';
      stageData.qc_inspection = 'SATISFIED';
      updateTripFields.cip_status = 'pass';
      // a tanker weighed empty before this order applied keeps 'tare_done'
      updateTripFields.trip_status = existingKeys.has('tare_weight') ? 'tare_done' : 'cip_done';
    }
    stageData.chemical_used = payload.chemical_used || 'Caustic Soda 1.5%';
    if (payload.vehicle_no) stageData.vehicle_no = payload.vehicle_no;
    if (payload.received_from) stageData.received_from = payload.received_from;
    if (payload.dc_number) stageData.dc_number = payload.dc_number;
    if (payload.dispatch_date) stageData.dispatch_date = payload.dispatch_date;
    if (payload.dispatch_time) stageData.dispatch_time = payload.dispatch_time;
    if (payload.cip_date) stageData.cip_date = payload.cip_date;
    if (payload.cip_time) stageData.cip_time = payload.cip_time;
    if (payload.cip_operator) stageData.cip_operator = payload.cip_operator;
    if (payload.cip_clean_types) stageData.cip_clean_types = payload.cip_clean_types;
    if (payload.is_cip_checked != null) stageData.is_cip_checked = payload.is_cip_checked;
    if (payload.remarks) stageData.remarks = payload.remarks;
    if (payload.ph_test) stageData.ph_test = payload.ph_test;
  } else if (stageKey === 'vehicle_exit') {
    stageData.gate_pass_number = payload.gate_pass_number || `GP-${Date.now().toString().slice(-6)}`;
    stageData.exit_time = new Date().toISOString();
    updateTripFields.receipt_time = new Date().toISOString().slice(11, 16);
    updateTripFields.trip_status = isQcRejected ? 'qc_rejected' : 'exited';
  }

  // 5. Persist the stage record, then the figures the reports read from the trip
  const doneAt = new Date().toISOString();
  const userName = actorName(req, 'Staff');
  await recordStage({
    tripId: id,
    stageKey,
    team: stageDef.team,
    status: stageStatus,
    data: stageData,
    userId: req.profile.id,
    userName,
    doneAt,
  });

  // 6. If QC was rejected, also mark 'unloaded' stage as explicitly 'skipped'
  if (stageKey === 'qc_completed' && stageStatus === 'rejected') {
    await recordStage({
      tripId: id,
      stageKey: 'unloaded',
      team: 'unloading',
      status: 'skipped',
      data: { note: 'Skipped (QC rejected)', reason: stageData.rejection_reason },
      userId: req.profile.id,
      userName,
      doneAt,
    });
  }

  // 7. Update the trip row
  const tripPatch: Record<string, unknown> = {
    status: updateTripFields.trip_status,
    driver_name: updateTripFields.driver_name,
    gross_weight_kg: updateTripFields.gross_weight_kg,
    tare_weight_kg: updateTripFields.tare_weight_kg,
    net_weight_kg: updateTripFields.net_weight_kg,
    received_litres: updateTripFields.received_qty,
    received_fat_pct: updateTripFields.received_fat_pct,
    received_snf_pct: updateTripFields.received_snf_pct,
    qc_status: updateTripFields.qc_status,
    cip_status: updateTripFields.cip_status,
  };
  if (stageKey === 'vehicle_entered') tripPatch.entered_at = doneAt;
  if (stageKey === 'vehicle_exit') tripPatch.exited_at = doneAt;
  for (const k of Object.keys(tripPatch)) {
    if (tripPatch[k] === undefined) delete tripPatch[k];
  }
  await updateTrip(id, tripPatch, req.profile.dairy_unit_id);
  if (['gross_weight', 'tare_weight', 'qc_completed', 'unloaded'].includes(stageKey)) {
    await applyWeightBasedLitres(id, req.profile.dairy_unit_id);
    await refreshAcknowledgements(id);
  }

  // 8. Audit log
  await writeAuditLog({
    dairy_unit_id: dairyUnitId,
    bmc_id: trip.bmc_id,
    entity_type: 'tanker_stage',
    entity_id: `${id}_${stageKey}`,
    action: `stage_${stageKey}_${stageStatus}`,
    changes: {
      stage: stageKey,
      status: stageStatus,
      data: stageData,
    },
    actor_id: req.user.id,
    actor_name: userName,
  });

  const updated = await fetchTrip(dairyUnitId, id);
  res.json(slimTankerForClient(enrichTankerRow(updated!.row, updated!.stages, settings)));
  // the tanker is weighed: its analyzer samples may already be waiting, so QC can complete now
  if (stageKey === 'gross_weight') void autoCompleteQcForTrip(String(dairyUnitId), Number(id)).catch((e: Error) => console.error('[auto-qc]', e.message));
}

// POST /tanker/:id/correct — Admin corrects stage data with mandatory reason
router.post('/:id/correct', requireRole('admin'), correctStageHandler);

async function correctStageHandler(req: import('express').Request, res: import('express').Response) {
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    const { stage_name, changes, reason } = req.body as {
      stage_name: TankerStageKey;
      changes: Record<string, unknown>;
      reason: string;
    };

    if (!reason || !reason.trim()) {
      res.status(400).json({ error: 'Correction requires a mandatory reason' });
      return;
    }
    if (!stage_name) {
      res.status(400).json({ error: 'stage_name is required' });
      return;
    }

    const found = await fetchTrip(dairyUnitId, String(req.params.id));
    if (!found) {
      res.status(404).json({ error: 'Tanker trip not found' });
      return;
    }
    const trip = found.row;
    const tripId = String(trip.id);

    const targetStage = found.stages.find((s) => s.stage_name === stage_name);
    if (!targetStage) {
      res.status(404).json({ error: `Stage ${stage_name} has not been recorded for this trip` });
      return;
    }
    const oldData = targetStage.stage_data;

    const plan = planCorrection({
      stage_name,
      changes: changes || {},
      stage: targetStage as any,
      trip: trip as Record<string, unknown>,
      stages: found.stages as any,
    });
    if (plan.error) {
      res.status(400).json({ error: plan.error });
      return;
    }

    // The destination chosen on the dispatch form (a trip value, not a stage field)
    const bodyDestination = (req.body as { destination_id?: unknown }).destination_id;
    const newDestinationId = bodyDestination !== undefined ? await resolveDestinationId(dairyUnitId, bodyDestination as string | null) : null;
    if (newDestinationId) await setTripDestination(dairyUnitId, tripId, newDestinationId);

    // Values kept on the BMC loading rows (seal, dispatch time, DC number) first: it can refuse the change
    await correctTripLoadings(tripId, dairyUnitId, String(trip.date ?? ''), { ...plan.loadingPatch, dcNumber: plan.dcNumber });
    if (plan.dispatchEdits) await correctDispatchQuality(tripId, dairyUnitId, plan.dispatchEdits);
    const doneAtIso = plan.doneAt ? istTimestamp(plan.doneAt.date, plan.doneAt.time) : undefined;
    if (doneAtIso && stage_name === 'vehicle_entered') plan.tripPatch.entered_at = doneAtIso;
    if (doneAtIso && stage_name === 'vehicle_exit') plan.tripPatch.exited_at = doneAtIso;

    const mergedData = {
      ...(oldData || {}),
      ...(changes || {}),
      ...plan.stageData,
      corrected_at: new Date().toISOString(),
      corrected_by: req.user.id,
      corrected_by_name: actorName(req, 'Admin'),
      correction_reason: reason.trim(),
    };

    const updatedStage = await updateStageData(tripId, stage_name, {
      data: mergedData,
      status: plan.stageStatus ?? ((changes?.status as any) || undefined),
      doneAt: doneAtIso,
    }, req.profile.dairy_unit_id);

    // Keep the figures the reports read in step with the corrected stage
    await updateTrip(tripId, plan.tripPatch, req.profile.dairy_unit_id);
    if (plan.rederiveLitres) await applyWeightBasedLitres(tripId, req.profile.dairy_unit_id);
    if (plan.refreshAck) await refreshAcknowledgements(tripId);

    await writeAuditLog({
      dairy_unit_id: dairyUnitId,
      bmc_id: trip.bmc_id,
      entity_type: 'tanker_stage_correction',
      entity_id: `${tripId}_${stage_name}`,
      action: 'correct_stage',
      changes: {
        stage: stage_name,
        reason: reason.trim(),
        old_value: oldData,
        new_value: newDestinationId ? { ...(changes ?? {}), destination_id: newDestinationId } : changes,
      },
      actor_id: req.user.id,
      actor_name: actorName(req, 'Admin'),
    });

    const [settings, updated] = await Promise.all([getZoneSettings(dairyUnitId), fetchTrip(dairyUnitId, tripId)]);

    res.json({
      message: 'Stage corrected successfully',
      updated_stage: updatedStage,
      trip: slimTankerForClient(enrichTankerRow(updated!.row, updated!.stages, settings)),
    });
  } catch (err) {
    sendError(res, err);
  }
}

// GET /tanker/:id/dispatch — the whole despatch note of a trip, for the admin's Edit / Modify form
router.get('/:id/dispatch', requireRole('admin'), async (req, res) => {
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    const found = await fetchTrip(dairyUnitId, String(req.params.id));
    if (!found) {
      res.status(404).json({ error: 'Tanker trip not found' });
      return;
    }
    res.json(await readDispatchForm(dairyUnitId, found.row, found.stages));
  } catch (err) {
    sendError(res, err);
  }
});

// PUT /tanker/:id/dispatch — Admin edits the whole despatch note (header, BMC lines, compartments)
router.put('/:id/dispatch', requireRole('admin'), async (req, res) => {
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    const reason = String(req.body?.reason ?? '').trim();
    if (!reason) {
      res.status(400).json({ error: 'Correction requires a mandatory reason' });
      return;
    }
    const found = await fetchTrip(dairyUnitId, String(req.params.id));
    if (!found) {
      res.status(404).json({ error: 'Tanker trip not found' });
      return;
    }
    const tripId = String(found.row.id);
    const saved = await saveDispatchEdit({
      dairyUnitId, row: found.row, stages: found.stages, body: req.body as DispatchEditBody, userId: req.profile.id,
    });
    await refreshAcknowledgements(tripId);

    await writeAuditLog({
      dairy_unit_id: dairyUnitId,
      bmc_id: found.row.bmc_id,
      entity_type: 'tanker_stage_correction',
      entity_id: `${tripId}_dispatch`,
      action: 'correct_dispatch',
      changes: { reason, old_value: saved.before, new_value: saved.after, total_litres: saved.total },
      actor_id: req.user.id,
      actor_name: actorName(req, 'Admin'),
    });

    const [settings, updated] = await Promise.all([getZoneSettings(dairyUnitId), fetchTrip(dairyUnitId, tripId)]);
    res.json({
      message: 'Despatch note updated',
      trip: slimTankerForClient(enrichTankerRow(updated!.row, updated!.stages, settings)),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /tanker/:id/remark — Admin adds remark or flags exception
router.post('/:id/remark', requireRole('admin'), async (req, res) => {
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    const { remark, is_exception } = req.body as {
      remark: string;
      is_exception?: boolean;
    };

    if (!remark || !remark.trim()) {
      res.status(400).json({ error: 'Remark content is required' });
      return;
    }

    const found = await fetchTrip(dairyUnitId, String(req.params.id));
    if (!found) {
      res.status(404).json({ error: 'Tanker trip not found' });
      return;
    }

    await writeAuditLog({
      dairy_unit_id: dairyUnitId,
      bmc_id: found.row.bmc_id,
      entity_type: 'tanker_dispatch',
      entity_id: found.row.id,
      action: is_exception ? 'mark_exception' : 'add_remark',
      changes: {
        remark: remark.trim(),
        is_exception: Boolean(is_exception),
      },
      actor_id: req.user.id,
      actor_name: actorName(req, 'Admin'),
    });

    res.json({ success: true, message: 'Remark recorded in audit log' });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /tanker/export/stage-wise — Export CSV with complete stage progression
router.get('/export/stage-wise', async (req, res) => {
  try {
    const { from, to, bmc_id } = req.query as Record<string, string>;
    const dairyUnitId = req.profile.dairy_unit_id;
    const settings = await getZoneSettings(dairyUnitId);
    const { rows, stages: stageMap } = await fetchTrips({
      dairyUnitId,
      ...dateRange(from, to),
      bmcId: bmcFilter(req, bmc_id),
    });


    const exportRows = rows.map((r) => {
      const tripId = String(r.id);
      const stages = (stageMap[tripId] ?? []) as StageRecordItem[];
      const enriched = enrichTankerRow(r, stages, settings);
      const u = r.bmcs as { name: string; bmc_code: string } | null;

      const rowOut: Record<string, any> = {
        'Date': formatDateDDMMYYYY(String(r.date)),
        'Tanker Number': r.tanker_number,
        'BMC': u?.name ?? '',
        'BMC Code': u?.bmc_code ?? '',
        'Driver': r.driver_name ?? '',
        'Seal Number': r.seal_number ?? '',
        'Dispatched (L)': r.quantity_dispatched,
        'Stage': enriched.journey.tripStatusLabel,
        'Waiting Team': enriched.journey.waitingTeamLabel,
        'Waiting (min)': enriched.journey.waitingSinceMinutes,
        'Delayed Flag': enriched.journey.isOverLimit ? 'YES' : 'NO',
        'Gross (kg)': enriched.calculated.gross_weight_kg ?? '',
        'Tare (kg)': enriched.calculated.tare_weight_kg ?? '',
        'Net (kg)': enriched.calculated.net_weight_kg ?? '',
        'Received (L)': enriched.calculated.received_litres ?? '',
        'Transit Loss (L)': enriched.calculated.transit_loss_litres ?? '',
        'Transit Loss (%)': enriched.calculated.transit_loss_pct ?? '',
        'Total Turnaround (min)': enriched.calculated.total_turnaround_min ?? '',
      };

      // Stage columns
      for (const st of enriched.stages) {
        rowOut[`${st.title} Status`] = st.status;
        rowOut[`${st.title} Done By`] = st.done_by_name ?? '';
        rowOut[`${st.title} Done At`] = st.done_at ?? '';
      }

      return rowOut;
    });

    const wb = XLSX.book_new();
    const ws = XLSX.json_to_sheet(exportRows);
    XLSX.book_append_sheet(wb, ws, 'Stage Progression');
    const csv = XLSX.sheet_to_csv(ws);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="Tanker_Stage_Progression_${Date.now()}.csv"`);
    res.send(csv);
  } catch (err) {
    sendError(res, err);
  }
});

// GET /tanker/export/pdf — PDF / Register format export
router.get('/export/pdf', async (req, res) => {
  try {
    const { from, to, bmc_id } = req.query as Record<string, string>;
    const dairyUnitId = req.profile.dairy_unit_id;
    const settings = await getZoneSettings(dairyUnitId);
    const { rows, stages: stageMap } = await fetchTrips({
      dairyUnitId,
      ...dateRange(from, to),
      bmcId: bmcFilter(req, bmc_id),
    });


    const enriched = rows.map((r) => {
      const tripId = String(r.id);
      const stages = (stageMap[tripId] ?? []) as StageRecordItem[];
      return enrichTankerRow(r, stages, settings);
    });

    res.json({
      title: 'Aavin Dairy Plant - Daily Tanker Receipt & Journey Register',
      date: new Date().toISOString(),
      dairy_unit_id: dairyUnitId,
      tankers: enriched,
    });
  } catch (err) {
    sendError(res, err);
  }
});

// PATCH /tanker/:id/receive — Admin legacy endpoint maintained for compatibility
router.patch('/:id/receive', requireRole('admin'), async (req, res) => {
  try {
    const dairyUnitId = req.profile.dairy_unit_id;
    const { received_qty, received_fat_pct, received_snf_pct } = req.body as {
      received_qty?: number;
      receipt_time?: string;
      received_fat_pct?: number;
      received_snf_pct?: number;
    };

    if (received_qty == null || !Number.isFinite(Number(received_qty)) || Number(received_qty) < 0) {
      res.status(400).json({ error: 'Valid non-negative received_qty is required' });
      return;
    }

    const existing = await fetchTrip(dairyUnitId, String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'Tanker dispatch record not found' });
      return;
    }
    const tripId = String(existing.row.id);

    const updateFields = {
      received_litres: +Number(received_qty).toFixed(2),
      received_fat_pct: received_fat_pct != null && String(received_fat_pct) !== '' ? +Number(received_fat_pct).toFixed(2) : null,
      received_snf_pct: received_snf_pct != null && String(received_snf_pct) !== '' ? +Number(received_snf_pct).toFixed(2) : null,
    };
    await updateTrip(tripId, updateFields, req.profile.dairy_unit_id);
    await refreshAcknowledgements(tripId);

    await writeAuditLog({
      dairy_unit_id: dairyUnitId,
      bmc_id: existing.row.bmc_id,
      entity_type: 'tanker_dispatch',
      entity_id: tripId,
      action: 'record_receipt',
      changes: updateFields,
      actor_id: req.user.id,
      actor_name: actorName(req, 'Admin'),
    });

    const [settings, updated] = await Promise.all([getZoneSettings(dairyUnitId), fetchTrip(dairyUnitId, tripId)]);
    res.json(slimTankerForClient(enrichTankerRow(updated!.row, updated!.stages, settings)));
  } catch (err) {
    sendError(res, err);
  }
});

// DELETE /tanker/:id — admin only removes a trip
router.delete('/:id', requireRole('admin'), async (req, res) => {
  try {
    const result = await deleteTrip(
      req.profile.dairy_unit_id,
      String(req.params.id),
      bmcFilter(req),
    );
    if (result === 'not_found') {
      res.status(404).json({ error: 'Tanker dispatch record not found' });
      return;
    }
    if (result === 'locked') {
      res.status(409).json({ error: 'This tanker has already reached the dairy unit and can no longer be changed' });
      return;
    }
    res.status(204).send();
  } catch (err) {
    sendError(res, err);
  }
});

export default router;

/**
 * Record a stage for the server itself (the QC analyzer completing QC): the same handler the screens call, so the same
 * checks, trip figures, litres and acknowledgement follow-up run, with no person logged in.
 */
export async function recordStageAsSystem(unit: string, tripId: number | string, stageKey: TankerStageKey, body: Record<string, unknown>, actor: string): Promise<{ ok: boolean; message: string }> {
  return runAsSystem(recordStageHandler, unit, { id: String(tripId), stageKey }, body, actor, 'recorded');
}

/** Correct a recorded stage for the server itself (a newer analyzer test): the same handler as the admin's Edit. */
export async function correctStageAsSystem(unit: string, tripId: number | string, stageKey: TankerStageKey, changes: Record<string, unknown>, reason: string, actor: string): Promise<{ ok: boolean; message: string }> {
  return runAsSystem(correctStageHandler, unit, { id: String(tripId) }, { stage_name: stageKey, changes, reason }, actor, 'corrected');
}

async function runAsSystem(handler: (req: import('express').Request, res: import('express').Response) => Promise<unknown>, unit: string, params: Record<string, string>, body: Record<string, unknown>, actor: string, done: string): Promise<{ ok: boolean; message: string }> {
  let status = 200;
  let answer: unknown = null;
  const res = { status(code: number) { status = code; return this; }, json(b: unknown) { answer = b; return this; } } as unknown as import('express').Response;
  const req = { params, body, profile: { id: null, role: 'admin', dairy_unit_id: unit, full_name: actor }, user: { id: null, email: actor } } as unknown as import('express').Request;
  try { await handler(req, res); } catch (err) { return { ok: false, message: (err as Error).message }; }
  if (status >= 400) return { ok: false, message: String((answer as { error?: string } | null)?.error ?? `status ${status}`) };
  return { ok: true, message: done };
}
