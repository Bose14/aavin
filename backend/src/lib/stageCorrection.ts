import { at } from './json';
/**
 * Admin corrections to a recorded tanker stage.
 *
 * Works out, for the stage being corrected, the stage's own status, the figures that live on the
 * trip row and what has to be recalculated afterwards (litres from weights and QC quality, and the
 * acknowledgement figures the Milk Ack reports read). Pure: no database access.
 */

export interface CorrectionStage { stage_name: string; status: string; stage_data?: Record<string, unknown> | null }

export interface CorrectionPlan {
  error?: string;
  /** Status to store on the corrected stage (unchanged when null). */
  stageStatus: 'done' | 'rejected' | null;
  /** Extra values merged into the stage's own data, so the stage and the trip agree. */
  stageData: Record<string, unknown>;
  tripPatch: Record<string, unknown>;
  /** Re-derive the received litres from weights and QC quality. */
  rederiveLitres: boolean;
  /** Refresh the acknowledgement figures read by the Milk Ack reports. */
  refreshAck: boolean;
  /** Values that live on the BMC loading rows of the trip (outlet seal on all, dispatch time on the first). */
  loadingPatch: { outlet_seal_no?: string; dispatch_time_text?: string };
  /** New DC number (the trip's loading and acknowledgement rows carry it). */
  dcNumber?: string;
  /** New litres / fat / SNF / temperature of what each BMC loaded into each cell (gross weight form). */
  dispatchEdits?: Array<{
    loading_ids?: string[];
    key: string; qty: number; fat: number; snf: number; temp: number | null;
    cob?: 'Negative' | 'Positive' | null; manhole_seal?: string | null; valve_seal?: string | null; advice_no?: string | null;
  }>;
  /** The date and time typed on the stage's form (ISO date + "hh:mm AM"): the moment the stage is shown as done at. */
  doneAt?: { date: string; time: string };
}

/** "2026-12-01", "01/12/2026" or "01-12-2026" as an ISO date; null when it is not a date. */
export function parseFormDate(v: unknown): string | null {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let y: number; let mo: number; let d: number;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; } else {
    m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (!m) return null;
    d = +m[1]; mo = +m[2]; y = +m[3];
  }
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Which form fields hold the date and time of each stage. */
const MOMENT_FIELDS: Record<string, [string, string]> = {
  vehicle_entered: ['entry_date', 'entry_time'],
  gross_weight: ['gross_date', 'entry_time'],
  tare_weight: ['tare_date', 'tare_time'],
  qc_completed: ['qc_date', 'qc_time'],
  cip_completed: ['cip_date', 'cip_time'],
  unloaded: ['unloading_date', 'unloading_time'],
  vehicle_exit: ['exit_date', 'exit_time'],
};

export function stageMomentFromChanges(stageName: string, changes: Record<string, unknown>): { error?: string; doneAt?: { date: string; time: string } } {
  const keys = MOMENT_FIELDS[stageName];
  if (!keys) return {};
  const [dateKey, timeKey] = keys;
  if (!(changes[dateKey] !== undefined && changes[dateKey] !== null && changes[dateKey] !== '')) return {};
  const date = parseFormDate(changes[dateKey]);
  if (!date) return { error: 'Enter the date as DD/MM/YYYY.' };
  const time = String(changes[timeKey] ?? '').trim();
  if (!/\d{1,2}:\d{2}/.test(time)) return { error: 'Enter the time as HH:MM with AM or PM.' };
  return { doneAt: { date, time } };
}

const has = (v: unknown) => v !== undefined && v !== null && v !== '';
const text = (v: unknown) => String(v).trim();

const fail = (error: string): CorrectionPlan => ({
  error, stageStatus: null, stageData: {}, tripPatch: {}, rederiveLitres: false, refreshAck: false, loadingPatch: {},
});

/** Litre-weighted fat / SNF of the received quality lines (lines without fat and SNF are ignored). */
export function weightedQuality(lines: unknown): { fat: number; snf: number } | null {
  if (!Array.isArray(lines)) return null;
  let q = 0; let f = 0; let s = 0;
  for (const item of lines) {
    const w = Number(at(item, 'qty')) || 1;
    const fat = Number(at(item, 'fat'));
    const snf = Number(at(item, 'snf'));
    if (Number.isFinite(fat) && Number.isFinite(snf) && fat > 0 && snf > 0) { q += w; f += fat * w; s += snf * w; }
  }
  return q > 0 ? { fat: +(f / q).toFixed(2), snf: +(s / q).toFixed(2) } : null;
}

export function planCorrection(input: {
  stage_name: string;
  changes: Record<string, unknown>;
  stage: CorrectionStage;
  trip: Record<string, unknown>;
  stages: CorrectionStage[];
}): CorrectionPlan {
  const { stage_name, changes, stage, trip, stages } = input;
  const plan: CorrectionPlan = { stageStatus: null, stageData: {}, tripPatch: {}, rederiveLitres: false, refreshAck: false, loadingPatch: {} };

  // The date and time typed on the form become the moment the stage is shown as done at
  const moment = stageMomentFromChanges(stage_name, changes);
  if (moment.error) return fail(moment.error);
  if (moment.doneAt) plan.doneAt = moment.doneAt;

  if (stage_name === 'gross_weight' && Array.isArray(changes.quality_breakdown)) {
    const edits: NonNullable<CorrectionPlan['dispatchEdits']> = [];
    for (const r of changes.quality_breakdown as Array<Record<string, unknown>>) {
      if (!r || !has(r.key)) continue;
      const qty = Number(r.qty); const fat = Number(r.fat); const snf = Number(r.snf);
      const temp = has(r.temp) ? Number(r.temp) : null;
      if (!Number.isFinite(qty) || qty <= 0) return fail('Enter valid dispatch litres for every row.');
      if (!Number.isFinite(fat) || fat <= 0 || fat > 15) return fail('Enter a valid dispatch fat % for every row.');
      if (!Number.isFinite(snf) || snf <= 0 || snf > 15) return fail('Enter a valid dispatch SNF % for every row.');
      if (temp != null && !Number.isFinite(temp)) return fail('Enter a valid temperature.');
      const edit: NonNullable<CorrectionPlan['dispatchEdits']>[number] = { key: text(r.key), qty, fat, snf, temp };
      if (r.cob !== undefined) {
        const cob = has(r.cob) ? text(r.cob) : '';
        if (cob && cob !== 'Negative' && cob !== 'Positive') return fail('COB must be Negative or Positive.');
        edit.cob = (cob || null) as 'Negative' | 'Positive' | null;
      }
      if (r.manhole_seal !== undefined) edit.manhole_seal = has(r.manhole_seal) ? text(r.manhole_seal).toUpperCase() : null;
      if (r.valve_seal !== undefined) edit.valve_seal = has(r.valve_seal) ? text(r.valve_seal).toUpperCase() : null;
      if (r.advice_no !== undefined) edit.advice_no = has(r.advice_no) ? text(r.advice_no).toUpperCase() : null;
      if (Array.isArray(r.loading_ids)) edit.loading_ids = (r.loading_ids as unknown[]).map(String);
      edits.push(edit);
    }
    if (edits.length) { plan.dispatchEdits = edits; plan.refreshAck = true; }
  }

  // A changed DC number applies to the trip's loading rows whatever stage form it was typed on
  if (has(changes.dc_number) && text(changes.dc_number) !== text(trip.dc_number ?? '')) {
    plan.dcNumber = text(changes.dc_number);
    plan.stageData.dc_number = plan.dcNumber;
  }
  const old = (stage.stage_data ?? {}) as Record<string, unknown>;
  const recorded = (name: string) => stages.some((s) => s.stage_name === name && s.status !== 'skipped');

  switch (stage_name) {
    case 'vehicle_entered': {
      if (has(changes.driver_name)) plan.tripPatch.driver_name = text(changes.driver_name);
      if (has(changes.driver_phone)) plan.tripPatch.driver_phone = text(changes.driver_phone);
      const seal = has(changes.seal_number) ? changes.seal_number : changes.outlet_seal_no;
      if (has(seal)) {
        plan.loadingPatch.outlet_seal_no = text(seal).toUpperCase();
        plan.stageData.seal_number = plan.loadingPatch.outlet_seal_no;
        plan.stageData.outlet_seal_no = plan.loadingPatch.outlet_seal_no;
      }
      if (has(changes.dispatch_date) && String(changes.dispatch_date).slice(0, 10) !== String(trip.date ?? '').slice(0, 10)) {
        return fail('The dispatch date cannot be changed here because the BMC stock is dated by it. Correct it from the BMC dispatch instead.');
      }
      if (has(changes.dispatch_time)) plan.loadingPatch.dispatch_time_text = text(changes.dispatch_time);
      return plan;
    }
    case 'gross_weight':
    case 'tare_weight': {
      const isGross = stage_name === 'gross_weight';
      const key = isGross ? 'gross_weight_kg' : 'tare_weight_kg';
      if (!has(changes[key])) return plan;
      const value = Number(changes[key]);
      if (!Number.isFinite(value) || value <= 0) return fail(`Enter a valid ${isGross ? 'gross' : 'tare'} weight.`);
      const other = trip[isGross ? 'tare_weight_kg' : 'gross_weight_kg'];
      const otherKg = has(other) ? Number(other) : null;
      const gross = isGross ? value : otherKg;
      const tare = isGross ? otherKg : value;
      if (gross != null && tare != null && tare >= gross) {
        return fail(`Tare weight (${tare} kg) must be less than gross weight (${gross} kg).`);
      }
      plan.tripPatch[key] = value;
      const net = gross != null && tare != null ? +(gross - tare).toFixed(2) : null;
      if (net != null) { plan.tripPatch.net_weight_kg = net; plan.stageData.net_weight_kg = net; }
      plan.rederiveLitres = true;
      plan.refreshAck = true;
      return plan;
    }
    case 'qc_completed': {
      const wasRejected = stage.status === 'rejected';
      const nowRejected = changes.qc_status === 'rejected' || changes.accepted === false || (changes.qc_status == null && wasRejected);
      if (nowRejected !== wasRejected) {
        return fail('The QC decision (accepted or rejected) cannot be changed here. Correct the quality values instead.');
      }
      if (nowRejected) {
        const reason = has(changes.rejection_reason) ? text(changes.rejection_reason) : text(old.rejection_reason ?? '');
        if (!reason) return fail('A rejection reason is required.');
        plan.stageStatus = 'rejected';
        plan.stageData.rejection_reason = reason;
        return plan;
      }
      let fat = has(changes.received_fat_pct) ? Number(changes.received_fat_pct) : null;
      let snf = has(changes.received_snf_pct) ? Number(changes.received_snf_pct) : null;
      if ((fat == null || snf == null) && has(changes.received_quality)) {
        const w = weightedQuality(changes.received_quality);
        if (w) { if (fat == null) fat = w.fat; if (snf == null) snf = w.snf; }
      }
      fat ??= has(old.received_fat_pct) ? Number(old.received_fat_pct) : null;
      snf ??= has(old.received_snf_pct) ? Number(old.received_snf_pct) : null;
      if (fat == null || snf == null || !Number.isFinite(fat) || !Number.isFinite(snf) || fat <= 0 || snf <= 0) {
        return fail('Fat % and SNF % are required for an accepted QC.');
      }
      plan.stageStatus = 'done';
      plan.stageData.qc_status = 'accepted';
      plan.stageData.received_fat_pct = fat;
      plan.stageData.received_snf_pct = snf;
      plan.tripPatch.received_fat_pct = fat;
      plan.tripPatch.received_snf_pct = snf;
      plan.rederiveLitres = true;
      plan.refreshAck = true;
      return plan;
    }
    case 'unloaded': {
      // Litres typed in by the admin are respected; otherwise they follow the weights and QC quality
      if (has(changes.unloaded_litres)) {
        const litres = Number(changes.unloaded_litres);
        if (!Number.isFinite(litres) || litres < 0) return fail('Enter valid unloaded litres.');
        plan.tripPatch.received_litres = litres;
      } else {
        plan.rederiveLitres = true;
      }
      plan.refreshAck = true;
      return plan;
    }
    case 'cip_completed': {
      const unsatisfied = ['UNSATISFIED', 'UNSATISFACTORY'].includes(String(changes.qc_inspection ?? '').toUpperCase())
        || ['fail', 'unsatisfied'].includes(String(changes.cip_status ?? '').toLowerCase());
      const decided = has(changes.qc_inspection) || has(changes.cip_status);
      const wasUnsatisfied = stage.status === 'rejected';
      const nowUnsatisfied = decided ? unsatisfied : wasUnsatisfied;
      if (nowUnsatisfied !== wasUnsatisfied && recorded('vehicle_exit')) {
        return fail('The CIP result cannot be changed because the tanker has already left.');
      }
      plan.stageStatus = nowUnsatisfied ? 'rejected' : 'done';
      plan.stageData.cip_status = nowUnsatisfied ? 'unsatisfied' : 'pass';
      plan.stageData.qc_inspection = nowUnsatisfied ? 'UNSATISFIED' : 'SATISFIED';
      plan.tripPatch.cip_status = nowUnsatisfied ? 'unsatisfied' : 'pass';
      if (!recorded('vehicle_exit')) plan.tripPatch.status = nowUnsatisfied ? 'cip_unsatisfied' : recorded('tare_weight') ? 'tare_done' : 'cip_done';
      return plan;
    }
    case 'vehicle_exit': {
      if (has(changes.security_guard)) plan.tripPatch.security_guard = text(changes.security_guard);
      if (has(changes.gate_pass_number)) plan.tripPatch.gate_pass_no = text(changes.gate_pass_number);
      return plan;
    }
    default:
      return plan;
  }
}
