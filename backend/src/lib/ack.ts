/**
 * Acknowledgement of each BMC's dispatch once a tanker has been received at the dairy unit.
 *
 * The dairy unit measures one received quantity for the whole tanker, so it is shared back to the
 * BMCs in proportion to the litres each one sent. Fat and SNF follow the BMC workings sheet: the tanker's
 * received fat/SNF (the cells' QC results weighted by litres, to 2 decimals) is compared with what the BMCs
 * sent (litres-weighted), and each BMC's own sent value is scaled by that ratio:
 *
 *   ack_fat_i = sent_fat_i x (received_fat / sent_avg_fat)      (same for SNF)
 *
 * This is the sheet's "fat kg / acknowledged litres" per BMC, and the litres-weighted average of the
 * acknowledged BMCs is exactly the received tanker value.
 */
import { supabase } from '../supabase';
import { r2 } from './common';

export interface AckInputRow {
  bmc_id: string;
  dc_number: string;
  /** Litres this BMC loaded into each cell, e.g. { FC: 3000 } */
  cell_litres: Record<string, number>;
  /** Fat / SNF % this BMC sent (litres-weighted over its loadings); missing when it was not recorded */
  sent_fat?: number | null;
  sent_snf?: number | null;
}

export interface CellQuality {
  fat: number;
  snf: number;
}

export interface AckResultRow {
  bmc_id: string;
  dc_number: string;
  ack_litres: number;
  ack_fat_pct: number;
  ack_snf_pct: number;
}

/** Specific gravity of milk from its fat and SNF %, as used in the statement. */
export function specificGravity(fat: number, snf: number): number {
  return Math.round((1 + (snf - (fat * 0.2 + 0.36)) / 250) * 10000) / 10000;
}

/**
 * Litres received = net milk weight (gross - tare, in kg) divided by the specific gravity of the received
 * milk (from the QC fat and SNF). Whole litres, as in the statement. Without fat/SNF the plant's density is used.
 */
export function litresFromNetWeight(netKg: number, fat: number | null, snf: number | null, fallbackDensity = 1.03): number {
  const sg = fat != null && snf != null && fat > 0 && snf > 0 ? specificGravity(fat, snf) : fallbackDensity;
  return Math.round(netKg / sg);
}

const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** Litres loaded into each cell, over all BMCs of the tanker. */
export function cellTotals(rows: AckInputRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) for (const [cell, l] of Object.entries(r.cell_litres)) out[cell] = (out[cell] ?? 0) + l;
  return out;
}

/** The tanker's fat and SNF: each cell's QC result weighted by the litres loaded into that cell (cells without a test use the fallback). */
export function tankerAverage(cellLitres: Record<string, number>, cellQuality: Record<string, CellQuality>, fallback: CellQuality): CellQuality {
  let total = 0;
  let fat = 0;
  let snf = 0;
  for (const [cell, l] of Object.entries(cellLitres)) {
    if (!(l > 0)) continue;
    const q = cellQuality[cell] ?? fallback;
    total += l;
    fat += l * q.fat;
    snf += l * q.snf;
  }
  return total > 0 ? { fat: fat / total, snf: snf / total } : fallback;
}

/**
 * Scale each BMC's sent value by received / sent average (litres-weighted over the BMCs that recorded a value).
 * A BMC without a sent value, or a tanker with no usable sent average, is acknowledged at the received value.
 */
export function scaleToReceived(litres: number[], sent: Array<number | null | undefined>, received: number): number[] {
  let w = 0;
  let sum = 0;
  sent.forEach((v, i) => {
    if (v != null && v > 0 && litres[i] > 0) { w += litres[i]; sum += litres[i] * v; }
  });
  const sentAvg = w > 0 ? sum / w : 0;
  return sent.map((v) => (v != null && v > 0 && sentAvg > 0 ? r4((v * received) / sentAvg) : r4(received)));
}

/** `received` is the tanker's fat/SNF as stored on the trip (2 decimals), the value the sheet scales to. */
export function allocateAcknowledgements(rows: AckInputRow[], receivedLitres: number, received: CellQuality): AckResultRow[] {
  const litresOf = (r: AckInputRow) => Object.values(r.cell_litres).reduce((s, v) => s + v, 0);
  const total = rows.reduce((s, r) => s + litresOf(r), 0);
  if (rows.length === 0 || total <= 0) return [];

  const litres = rows.map(litresOf);
  const fats = scaleToReceived(litres, rows.map((r) => r.sent_fat), received.fat);
  const snfs = scaleToReceived(litres, rows.map((r) => r.sent_snf), received.snf);
  let allocated = 0;
  return rows.map((row, idx) => {
    const isLast = idx === rows.length - 1;
    const ack = isLast ? r2(receivedLitres - allocated) : r2((litres[idx] / total) * receivedLitres);
    allocated = r2(allocated + ack);

    return {
      bmc_id: row.bmc_id,
      dc_number: row.dc_number,
      ack_litres: Math.max(0, ack),
      ack_fat_pct: fats[idx],
      ack_snf_pct: snfs[idx],
    };
  });
}

/** Per-cell fat/SNF from the QC form's received_quality list (one entry per cell). */
export function cellQualityFromQc(receivedQuality: unknown): Record<string, CellQuality> {
  const sums: Record<string, { w: number; fat: number; snf: number }> = {};
  if (!Array.isArray(receivedQuality)) return {};
  for (const item of receivedQuality as Array<Record<string, unknown>>) {
    const cell = String(item.cell ?? '').toUpperCase();
    const fat = Number(item.fat);
    const snf = Number(item.snf);
    if (!cell || !(fat > 0) || !(snf > 0)) continue;
    const w = Number(item.qty) > 0 ? Number(item.qty) : 1;
    const s = (sums[cell] ??= { w: 0, fat: 0, snf: 0 });
    s.w += w;
    s.fat += fat * w;
    s.snf += snf * w;
  }
  return Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, { fat: v.fat / v.w, snf: v.snf / v.w }]));
}

/**
 * Fat and SNF of the whole tanker for the QC form: the cells' QC results weighted by the litres actually loaded into
 * each cell. Returns null when the trip has no loadings or no cell test, so the caller keeps its own figures.
 */
export async function tankerAverageForTrip(tripId: string, receivedQuality: unknown, fallback: CellQuality): Promise<CellQuality | null> {
  const quality = cellQualityFromQc(receivedQuality);
  if (Object.keys(quality).length === 0) return null;
  const { data, error } = await supabase.from('trip_loadings').select('cell_key, quantity_litres').eq('trip_id', tripId);
  if (error || !data || data.length === 0) return null;
  const litres: Record<string, number> = {};
  for (const l of data) litres[l.cell_key] = (litres[l.cell_key] ?? 0) + Number(l.quantity_litres);
  return tankerAverage(litres, quality, fallback);
}

/**
 * Recalculate and store the per-BMC acknowledgement of one trip. Safe to call repeatedly:
 * it runs after unloading / QC and again after an admin correction. A trip that is not yet
 * QC-accepted and unloaded, or was rejected, has no acknowledgement rows.
 */
export async function syncTripAcknowledgements(tripId: string): Promise<void> {
  const { data: trip, error } = await supabase
    .from('tanker_trips')
    .select('id, status, qc_status, received_litres, received_fat_pct, received_snf_pct, direct_dispatch')
    .eq('id', tripId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!trip || trip.direct_dispatch) return;

  const ready = trip.status !== 'cancelled' && trip.qc_status === 'accepted' && trip.received_litres != null;
  const { data: existing } = await supabase.from('trip_acknowledgements').select('id, bmc_id, dc_number').eq('trip_id', tripId);

  if (!ready) {
    if (existing && existing.length > 0) await supabase.from('trip_acknowledgements').delete().eq('trip_id', tripId);
    return;
  }

  const [{ data: loadings, error: lErr }, { data: qcRows, error: qErr }] = await Promise.all([
    supabase.from('trip_loadings').select('bmc_id, dc_number, cell_key, quantity_litres, fat_pct, snf_pct, dispatch_at, id').eq('trip_id', tripId).order('dispatch_at').order('id'),
    supabase.from('trip_stages').select('data').eq('trip_id', tripId).eq('stage_key', 'qc_completed').eq('status', 'done').order('done_at', { ascending: false }).limit(1),
  ]);
  if (lErr) throw new Error(lErr.message);
  if (qErr) throw new Error(qErr.message);

  const groups = new Map<string, AckInputRow>();
  const sent = new Map<string, { fatL: number; fat: number; snfL: number; snf: number }>();
  for (const l of loadings ?? []) {
    const key = `${l.bmc_id}|${l.dc_number}`;
    const g = groups.get(key) ?? { bmc_id: String(l.bmc_id), dc_number: String(l.dc_number), cell_litres: {} };
    const litres = Number(l.quantity_litres);
    g.cell_litres[l.cell_key] = (g.cell_litres[l.cell_key] ?? 0) + litres;
    groups.set(key, g);
    const sv = sent.get(key) ?? { fatL: 0, fat: 0, snfL: 0, snf: 0 };
    if (Number(l.fat_pct) > 0) { sv.fatL += litres; sv.fat += litres * Number(l.fat_pct); }
    if (Number(l.snf_pct) > 0) { sv.snfL += litres; sv.snf += litres * Number(l.snf_pct); }
    sent.set(key, sv);
  }
  for (const [key, g] of groups) {
    const sv = sent.get(key);
    g.sent_fat = sv && sv.fatL > 0 ? sv.fat / sv.fatL : null;
    g.sent_snf = sv && sv.snfL > 0 ? sv.snf / sv.snfL : null;
  }

  const qcData = (qcRows?.[0]?.data ?? {}) as Record<string, unknown>;
  const stored = {
    fat: Number(trip.received_fat_pct ?? 0),
    snf: Number(trip.received_snf_pct ?? 0),
  };
  const rowList = [...groups.values()];
  // The trip's stored received fat/SNF is the value the BMCs are scaled to; without it use the QC cells' litres-weighted average
  const received = stored.fat > 0 && stored.snf > 0
    ? stored
    : tankerAverage(cellTotals(rowList), cellQualityFromQc(qcData.received_quality), stored);
  const result = allocateAcknowledgements(rowList, Number(trip.received_litres), received);

  if (result.length > 0) {
    const { error: upErr } = await supabase
      .from('trip_acknowledgements')
      .upsert(result.map((r) => ({ trip_id: tripId, ...r })), { onConflict: 'trip_id,bmc_id,dc_number' });
    if (upErr) throw new Error(upErr.message);
  }
  const keep = new Set(result.map((r) => `${r.bmc_id}|${r.dc_number}`));
  const stale = (existing ?? []).filter((e) => !keep.has(`${e.bmc_id}|${e.dc_number}`)).map((e) => e.id);
  if (stale.length > 0) await supabase.from('trip_acknowledgements').delete().in('id', stale);
}

/** Fill in acknowledgements for finished trips in a date range that do not have any yet. */
export async function ensureAcknowledgements(dairyUnitId: string, from?: string, to?: string): Promise<void> {
  let q = supabase
    .from('tanker_trips')
    .select('id, trip_acknowledgements(id)')
    .eq('dairy_unit_id', dairyUnitId)
    .eq('qc_status', 'accepted')
    .not('received_litres', 'is', null)
    .neq('status', 'cancelled');
  if (from) q = q.gte('trip_date', from);
  if (to) q = q.lte('trip_date', to);
  const { data } = await q;
  const missing = (data ?? []).filter((t) => !Array.isArray(t.trip_acknowledgements) || t.trip_acknowledgements.length === 0);
  for (const t of missing) {
    try {
      await syncTripAcknowledgements(String(t.id));
    } catch (e) {
      console.error('[ack] sync failed for trip', t.id, (e as Error).message);
    }
  }
}

/** Fill in acknowledgements for these trips if they do not have any yet (accepted and received only). */
export async function ensureAcknowledgementsFor(tripIds: string[]): Promise<void> {
  for (let i = 0; i < tripIds.length; i += 150) {
    const { data } = await supabase
      .from('tanker_trips')
      .select('id, trip_acknowledgements(id)')
      .in('id', tripIds.slice(i, i + 150))
      .eq('qc_status', 'accepted')
      .not('received_litres', 'is', null);
    const missing = (data ?? []).filter((t) => !Array.isArray(t.trip_acknowledgements) || t.trip_acknowledgements.length === 0);
    for (const t of missing) {
      try {
        await syncTripAcknowledgements(String(t.id));
      } catch (e) {
        console.error('[ack] sync failed for trip', t.id, (e as Error).message);
      }
    }
  }
}
