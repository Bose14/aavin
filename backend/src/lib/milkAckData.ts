import ExcelJS from 'exceljs';
import { supabase } from '../supabase';
import { chunk, fetchAllPages } from './paging';
import { ensureAcknowledgementsFor } from './ack';
import { buildAckDays, mergeInvoiceLines } from './milkAck';
import { loadNormsFor } from './normStore';
import type { AckDay, AckInput, AckRow } from './milkAck';
import { listTransfers } from './transferStore';
import { listDestinations } from './tripStore';
import { transfersToAckInputs } from './transferAck';
import { ddmmyyyy, milkModeLabel, one } from './common';
import type { AckLoadingRow, AckNearRow, AckStageRow, AckTripRow, MilkAckHistoryRow } from './rows';

const num = (v: unknown) => (v == null ? 0 : Number(v));

const istDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** Which date a trip is filed under: the day its acknowledgement was complete, or its dispatch date (trip_date). */
export type AckDateBasis = 'ack' | 'dispatch';

/** trip id -> the date it is filed under (see AckDateBasis), for the acknowledged trips whose date falls in the range. */
async function ackDatesInRange(dairyUnitId: string, from: string, to: string, basis: AckDateBasis, direct: boolean): Promise<Map<string, string>> {
  const fromIso = new Date(`${from}T00:00:00+05:30`).toISOString();
  const toIso = new Date(`${to}T23:59:59.999+05:30`).toISOString();
  let near: { data: Array<{ trip_id?: string | number; id?: string | number }> | null; error: { message: string } | null };
  if (basis === 'dispatch') {
    // trips dispatched in the range; the acknowledgement may have been completed on any later day
    near = await fetchAllPages<{ id: string | number }>((a, b) =>
      supabase.from('tanker_trips').select('id').eq('dairy_unit_id', dairyUnitId).neq('status', 'cancelled').gte('trip_date', from).lte('trip_date', to).order('id').range(a, b) as never,
    );
  } else {
    // trips with one of the two steps inside the range (a superset), then look at both steps of each
    near = await fetchAllPages<AckNearRow>((a, b) =>
      supabase
        .from('trip_stages')
        .select('trip_id, tanker_trips!inner(dairy_unit_id, status)')
        .in('stage_key', ['qc_completed', 'tare_weight'])
        .eq('status', 'done')
        .eq('tanker_trips.dairy_unit_id', dairyUnitId)
        .neq('tanker_trips.status', 'cancelled')
        .gte('done_at', fromIso)
        .lte('done_at', toIso)
        .order('id')
        .range(a, b) as never,
    );
  }
  if (near.error) throw new Error(near.error.message);
  const candidates = [...new Set((near.data ?? []).map((r) => String(r.trip_id ?? r.id)))];
  if (direct && basis === 'ack') {
    // sent straight from the BMCs: no plant stages, so they are filed under their dispatch date
    const { data, error } = await supabase.from('tanker_trips').select('id').eq('dairy_unit_id', dairyUnitId).eq('direct_dispatch', true).gte('trip_date', from).lte('trip_date', to);
    if (error) throw new Error(error.message);
    for (const t of data ?? []) if (!candidates.includes(String(t.id))) candidates.push(String(t.id));
  }
  const out = new Map<string, string>();
  for (const ids of chunk(candidates)) {
    const [stages, trips] = await Promise.all([
      fetchAllPages<AckStageRow>((a, b) => supabase.from('trip_stages').select('trip_id, stage_key, done_at').in('trip_id', ids).in('stage_key', ['qc_completed', 'tare_weight']).eq('status', 'done').order('id').range(a, b) as never),
      fetchAllPages<AckTripRow>((a, b) => supabase.from('tanker_trips').select('id, qc_status, trip_date, direct_dispatch').in('id', ids).order('id').range(a, b) as never),
    ]);
    if (stages.error) throw new Error(stages.error.message);
    if (trips.error) throw new Error(trips.error.message);
    const qcStatus = new Map((trips.data ?? []).map((t) => [String(t.id), t.qc_status as string | null]));
    const tripDate = new Map((trips.data ?? []).map((t) => [String(t.id), String((t as { trip_date?: string }).trip_date ?? '')]));
    const at = new Map<string, { qc?: string; tare?: string }>();
    for (const r of stages.data ?? []) {
      const e = at.get(String(r.trip_id)) ?? {};
      if (r.stage_key === 'qc_completed') e.qc = String(r.done_at); else e.tare = String(r.done_at);
      at.set(String(r.trip_id), e);
    }
    for (const t of trips.data ?? []) {
      const day = tripDate.get(String(t.id)) ?? '';
      if (direct && t.direct_dispatch && t.qc_status && day >= from && day <= to) out.set(String(t.id), day);
    }
    for (const [id, e] of at) {
      if (!e.qc) continue;                                   // no QC yet: not acknowledged
      if (qcStatus.get(id) !== 'rejected' && !e.tare) continue; // accepted but the received quantity is not known yet
      const done = [e.qc, e.tare].filter((x): x is string => !!x).sort().pop()!;
      const day = basis === 'dispatch' ? (tripDate.get(id) ?? '') : istDay(done);
      if (day >= from && day <= to) out.set(id, day);
    }
  }
  return out;
}


/**
 * Loads the statement rows for a date range: live loadings + acknowledgements, imported history for the other dates.
 * A tanker is in the statement once, on the day its acknowledgement was complete: the later of QC completed and the
 * tare weight (which gives the received quantity). Entry, CIP and exit times do not move it, so a tanker that enters
 * on the 5th and exits on the 6th is still on one date. Tankers still waiting for QC or tare weight are not in it yet.
 * With basis 'dispatch' (the Milk ACK statement) the trip is filed under its dispatch date instead; it still needs QC and tare done.
 */
export async function loadAckDays(
  dairyUnitId: string, from: string, to: string, basis: AckDateBasis = 'ack',
  /** Also the tankers sent straight from the BMCs to another union. Off for the reports of milk received at our dairy. */
  { direct = false }: { direct?: boolean } = {},
): Promise<AckDay[]> {
  // these do not depend on the acknowledged trips: start them now and use them at the end
  const defaultDestP = loadDefaultDestination(dairyUnitId);
  const normsP = loadNormsFor(dairyUnitId);
  const ccToCcP = listTransfers(dairyUnitId, { from, to });
  for (const p of [defaultDestP, normsP, ccToCcP]) p.catch(() => undefined);
  const ackDateByTrip = await ackDatesInRange(dairyUnitId, from, to, basis, direct);
  const ackedTripIds = [...ackDateByTrip.keys()];

  // Received tankers get their acknowledgement filled in on first use, the same as the older export did.
  await ensureAcknowledgementsFor(ackedTripIds);
  const [history, loadings] = await Promise.all([
    fetchAllPages<MilkAckHistoryRow>((a, b) =>
      supabase
        .from('milk_ack_history')
        .select('ack_date, seq, shift, kind, route, milk_type, team, bmc_code, bmc_name, dest, tanker, inv_no, qty_litres, fat_pct, snf_pct, ack_litres, ack_fat_pct, ack_snf_pct')
        .eq('dairy_unit_id', dairyUnitId)
        .gte('ack_date', from)
        .lte('ack_date', to)
        .order('ack_date')
        .order('seq')
        .range(a, b) as never,
    ),
    (async () => {
      const all: AckLoadingRow[] = [];
      const parts = await Promise.all(chunk(ackedTripIds).map((ids) =>
        fetchAllPages<AckLoadingRow>((a, b) =>
          supabase
            .from('trip_loadings')
            .select('id, trip_id, bmc_id, dc_number, advice_no, shift, milk_type, quantity_litres, fat_pct, snf_pct, bmcs(name, team_name, kind, cc_code, route_name), tanker_trips!inner(trip_date, route_name, milk_mode, dairy_unit_id, status, dairy_destinations(code), tankers(vehicle_number, route_name, dairy_destinations(code)))')
            .in('trip_id', ids)
            .order('id')
            .range(a, b) as never,
        ),
      ));
      for (const r of parts) {
        if (r.error) return { data: null, error: r.error };
        all.push(...(r.data ?? []));
      }
      all.sort((x, y) => Number(x.id) - Number(y.id));
      return { data: all, error: null };
    })(),
  ]);
  for (const r of [history, loadings]) if (r.error) throw new Error(r.error.message);

  const live = loadings.data ?? [];
  const tripIds = [...new Set(live.map((l) => String(l.trip_id)))];
  const ackMap = new Map<string, { qty: number; fat: number; snf: number }>();
  const ackChunks = await Promise.all(
    chunk(tripIds).map((ids) =>
      supabase.from('trip_acknowledgements').select('trip_id, bmc_id, dc_number, ack_litres, ack_fat_pct, ack_snf_pct').in('trip_id', ids),
    ),
  );
  for (const { data, error } of ackChunks) {
    if (error) throw new Error(error.message);
    for (const a of data ?? []) {
      ackMap.set(`${a.trip_id}|${a.bmc_id}|${a.dc_number}`, { qty: num(a.ack_litres), fat: num(a.ack_fat_pct), snf: num(a.ack_snf_pct) });
    }
  }

  // Route = the trip's own route name, else the first BMC loaded on the tanker (never the BMC master's empty route)
  const firstBmcOfTrip = new Map<string, string>();
  for (const l of live) {
    const b = one(l.bmcs);
    if (b?.kind !== 'CC' && b?.name && !firstBmcOfTrip.has(String(l.trip_id))) firstBmcOfTrip.set(String(l.trip_id), String(b.name));
  }
  // Trips and tankers with no destination go to this dairy's own destination (the one named like the dairy unit)
  const defaultDest = await defaultDestP;

  let liveRows: AckInput[] = live.map((l) => {
    const bmc = one(l.bmcs);
    const trip = one(l.tanker_trips);
    const tanker = one(trip?.tankers);
    const isCc = bmc?.kind === 'CC';
    return {
      date: ackDateByTrip.get(String(l.trip_id)) ?? String(trip?.trip_date),
      shift: l.shift ?? 'EVE/MOR',
      kind: String(bmc?.kind ?? 'BMC'),
      route: isCc ? '' : String(trip?.route_name || firstBmcOfTrip.get(String(l.trip_id)) || ''),
      milk_type: String(l.milk_type ?? 'RCM'),
      milk_mode: milkModeLabel(trip?.milk_mode),
      team: String(bmc?.team_name ?? ''),
      code: bmc?.cc_code != null ? Number(bmc.cc_code) : null,
      name: String(bmc?.name ?? '').toUpperCase(),
      // the destination chosen for the trip; older trips fall back to the tanker's
      dest: String(one(trip?.dairy_destinations)?.code ?? one(tanker?.dairy_destinations)?.code ?? defaultDest),
      tanker: String(tanker?.vehicle_number ?? ''),
      inv_no: String(l.dc_number ?? ''),
      serial: String(l.dc_number ?? ''),
      qty: num(l.quantity_litres),
      fat: num(l.fat_pct),
      snf: num(l.snf_pct),
      ack: ackMap.get(`${l.trip_id}|${l.bmc_id}|${l.dc_number}`) ?? null,
      // each trip is its own block: two trips of one tanker acknowledged on the same day keep their own TOTAL
      block: `trip-${l.trip_id}`,
    };
  });
  // one line per BMC per DC (the acknowledgement is per DC); the invoice column then shows the advice number(s) of that line
  const adviceOf = new Map<AckInput, string>();
  liveRows.forEach((r, i) => { const a = String((live[i] as { advice_no?: string | null } | undefined)?.advice_no ?? '').trim(); if (a) adviceOf.set(r, a); });
  const adviceByLine = new Map<string, string[]>();
  const lineKey = (r: AckInput) => `${r.date}|${r.block ?? ''}|${r.tanker}|${r.code ?? r.name}|${r.inv_no}|${r.shift}|${r.milk_type}`;
  for (const r of liveRows) {
    const a = adviceOf.get(r);
    if (!a) continue;
    const list = adviceByLine.get(lineKey(r)) ?? [];
    if (!list.includes(a)) list.push(a);
    adviceByLine.set(lineKey(r), list);
  }
  liveRows = mergeInvoiceLines(liveRows).map((r) => {
    const advice = adviceByLine.get(lineKey(r));
    return advice && advice.length > 0 ? { ...r, inv_no: advice.join('/') } : r;
  });
  // CC to CC dispatches from our dairy sit in the same statement (kind CC, no route)
  const ccToCc = transfersToAckInputs((await ccToCcP) as never);
  const liveDates = new Set(liveRows.map((r) => r.date));
  liveRows.push(...ccToCc);
  // routes first, lines without a route (CC to CC) at the end of the day, as on the printed statement
  liveRows.sort((a, b) => a.date.localeCompare(b.date) || Number(a.route === '') - Number(b.route === '') || a.route.localeCompare(b.route) || String(a.block ?? '').localeCompare(String(b.block ?? ''), undefined, { numeric: true }) || (a.code ?? 0) - (b.code ?? 0));

  const historyRows: AckInput[] = (history.data ?? [])
    .filter((h) => !liveDates.has(String(h.ack_date)))
    .map((h) => ({
      date: String(h.ack_date),
      shift: String(h.shift),
      block: String(h.shift),
      kind: String(h.kind),
      route: String(h.route),
      milk_type: String(h.milk_type),
      team: String(h.team),
      code: h.bmc_code != null ? Number(h.bmc_code) : null,
      name: String(h.bmc_name),
      dest: String(h.dest),
      tanker: String(h.tanker),
      inv_no: String(h.inv_no),
      qty: num(h.qty_litres),
      fat: num(h.fat_pct),
      snf: num(h.snf_pct),
      ack: h.ack_litres != null ? { qty: num(h.ack_litres), fat: num(h.ack_fat_pct), snf: num(h.ack_snf_pct) } : null,
    }));

  return buildAckDays([...historyRows, ...liveRows], await normsP);
}

type Col = { header: string; width: number; get: (r: AckRow) => string | number | null; fmt?: string };
const n1 = '#,##0.0';
const n2 = '0.00';
const n3 = '0.000';
const n0 = '#,##0';
const signed = '+#,##0.0;-#,##0.0;0.0';

const COLS: Col[] = [
  { header: 'Date', width: 11, get: (r) => ddmmyyyy(r.date) },
  { header: 'MOR/EVE', width: 9, get: (r) => r.shift },
  { header: 'BMC/CC', width: 7, get: (r) => r.kind },
  { header: 'NAME OF THE ROUTE', width: 26, get: (r) => r.route },
  { header: 'TYPE OF MILK', width: 8, get: (r) => r.milk_type },
  { header: 'MODE OF MILK', width: 11, get: (r) => r.milk_mode },
  { header: 'NAME OF THE TEAM', width: 9, get: (r) => r.team },
  { header: 'BMC/CC-CODE', width: 8, get: (r) => r.code },
  { header: 'NAME OF THE BMC/CC', width: 26, get: (r) => r.name },
  { header: 'DEST', width: 6, get: (r) => r.dest },
  { header: 'Tanker No.', width: 13, get: (r) => r.tanker },
  { header: 'Inv/Adv.No', width: 10, get: (r) => r.inv_no },
  { header: 'Dmr/Inv.Qty (In Lts.)', width: 11, get: (r) => r.qty, fmt: n0 },
  { header: 'Inv. Fat%', width: 7, get: (r) => r.fat, fmt: n2 },
  { header: 'Inv. Snf%', width: 7, get: (r) => r.snf, fmt: n2 },
  { header: 'Dmr/Inv. LIT- FAT', width: 10, get: (r) => r.lit_fat, fmt: n2 },
  { header: 'Dmr/Inv. LIT- SNF', width: 10, get: (r) => r.lit_snf, fmt: n3 },
  { header: 'Dmr/Inv.Qty (In Kg)', width: 11, get: (r) => r.kg, fmt: n0 },
  { header: 'Sp.Gr.', width: 8, get: (r) => r.sg, fmt: '0.0000' },
  { header: 'Dmr/Inv. Kg Fat', width: 10, get: (r) => r.kg_fat, fmt: n3 },
  { header: 'Dmr/Inv. Kg Snf', width: 10, get: (r) => r.kg_snf, fmt: n3 },
  { header: 'Ack. Qty (In Lts.)', width: 11, get: (r) => r.ack_qty, fmt: n0 },
  { header: 'Ack. Fat%', width: 7, get: (r) => r.ack_fat, fmt: n2 },
  { header: 'Ack. Snf%', width: 7, get: (r) => r.ack_snf, fmt: n2 },
  { header: 'Ack. LIT- FAT', width: 10, get: (r) => r.ack_lit_fat, fmt: n3 },
  { header: 'Ack. LIT- SNF', width: 10, get: (r) => r.ack_lit_snf, fmt: n3 },
  { header: 'Ack. Qty (In Kg.)', width: 11, get: (r) => r.ack_kg, fmt: n0 },
  { header: 'Sp.Gr.', width: 8, get: (r) => r.ack_sg, fmt: '0.0000' },
  { header: 'Ack. KG FAT', width: 10, get: (r) => r.ack_kg_fat, fmt: n3 },
  { header: 'Ack. KG SNF', width: 10, get: (r) => r.ack_kg_snf, fmt: n3 },
  { header: 'QTY -DIFF (LIT)', width: 9, get: (r) => r.qty_diff, fmt: n1 },
  { header: 'DIFF-FAT KG', width: 8, get: (r) => r.diff_fat_kg, fmt: n1 },
  { header: 'DIFF-SNF KG', width: 8, get: (r) => r.diff_snf_kg, fmt: n1 },
  { header: 'FAT LIT-DIFF', width: 8, get: (r) => r.fat_lit_diff, fmt: n1 },
  { header: 'SNF LIT-DIFF', width: 8, get: (r) => r.snf_lit_diff, fmt: n1 },
  { header: '30 KG-MILK', width: 8, get: (r) => r.kg30, fmt: n1 },
  { header: '30 KG- MILK (LIT)', width: 9, get: (r) => r.kg30_lit, fmt: n1 },
  { header: '30 KG- MILK LIT FAT', width: 9, get: (r) => r.kg30_lit_fat, fmt: n1 },
  { header: '30 KG- MILK LIT SNF', width: 9, get: (r) => r.kg30_lit_snf, fmt: n1 },
  { header: '0.032% FAT', width: 8, get: (r) => r.p032_fat, fmt: n1 },
  { header: '0.032% SNF', width: 8, get: (r) => r.p032_snf, fmt: n1 },
  { header: 'Allowed Norms. Total Lit Fat', width: 10, get: (r) => r.allowed_fat, fmt: n1 },
  { header: 'Allowed Norms. Total Lit Snf', width: 10, get: (r) => r.allowed_snf, fmt: n1 },
  { header: 'Above Norms Lit Fat', width: 9, get: (r) => r.above_fat, fmt: n1 },
  { header: 'Above Norms Lit Snf', width: 9, get: (r) => r.above_snf, fmt: n1 },
  { header: 'Net Loss Fat', width: 8, get: (r) => r.loss_fat, fmt: n1 },
  { header: 'Net Loss Snf', width: 8, get: (r) => r.loss_snf, fmt: n1 },
];

/** Excess (+) / Short (-) against the norms. The screen shows it after Net Loss; downloaded files show it instead. */
const EXCESS_COLS: Col[] = [
  { header: 'Excess/Short Fat', width: 9, get: (r) => r.above_fat, fmt: signed },
  { header: 'Excess/Short Snf', width: 9, get: (r) => r.above_snf, fmt: signed },
];
const VIEW_COLS: Col[] = [...COLS, ...EXCESS_COLS];
const DOWNLOAD_COLS: Col[] = [...COLS.slice(0, -2), ...EXCESS_COLS];

const thin = { style: 'thin' as const };
const box = { top: thin, bottom: thin, left: thin, right: thin };

function formatExcelCell(v: string | number | null, fmt?: string): string | number | null {
  if (typeof v !== 'number' || !fmt) return v;
  if (fmt === signed) {
    const t = v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return Number(t.replace(/,/g, '')) > 0 ? `+${t}` : t === '-0.0' ? '0.0' : t;
  }
  if (fmt === n0) return Math.round(v).toLocaleString('en-US');
  if (fmt === n1) return v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (fmt === n2) return v.toFixed(2);
  if (fmt === n3) return v.toFixed(3);
  if (fmt === '0.0000') return v.toFixed(4);
  return v;
}

/** The statement as plain columns and rows: for viewing on screen, or (`download`) with the same cells as the Excel file. */
export function ackSheetTable(days: AckDay[], download = false): { columns: string[]; widths: number[]; rows: Array<Array<string | number | null>> } {
  const cols = download ? DOWNLOAD_COLS : VIEW_COLS;
  return {
    columns: cols.map((c) => c.header),
    widths: cols.map((c) => c.width),
    rows: days.flatMap((d) =>
      d.rows.map((r) => cols.map((c) => {
        const v = c.get(r);
        if (c.header === 'NAME OF THE BMC/CC' && r.is_total) return 'TOTAL';
        return formatExcelCell(v, c.fmt);
      })),
    ),
  };
}

/** One workbook, one sheet, in the layout of the MILK ACK sheet. Pass the sheet name (e.g. "1-10"). */
export async function buildAckWorkbook(days: AckDay[], title: string, sheetName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow([title]).font = { bold: true, size: 13 };
  const head = ws.addRow(DOWNLOAD_COLS.map((c) => c.header));
  head.font = { bold: true };
  head.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
  head.height = 48;
  head.eachCell((c) => { c.border = box; });
  DOWNLOAD_COLS.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; });

  for (const day of days) {
    ws.addRow([ddmmyyyy(day.date)]).font = { bold: true };
    for (const r of day.rows) {
      const row = ws.addRow(DOWNLOAD_COLS.map((c) => c.get(r)));
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        cell.border = box;
        const fmt = DOWNLOAD_COLS[col - 1]?.fmt;
        if (fmt) cell.numFmt = fmt;
      });
      if (r.is_total) {
        row.font = { bold: true };
        row.eachCell({ includeEmpty: true }, (cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F4FC' } }; });
      }
    }
  }
  ws.views = [{ state: 'frozen', ySplit: 2, xSplit: 9 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}


/** The destination code of this dairy itself (e.g. the 'Namakkal Dairy' row for the Namakkal unit); '' when none matches. */
async function loadDefaultDestination(dairyUnitId: string): Promise<string> {
  const own = (await listDestinations(dairyUnitId)).find((d) => d.is_default);
  return own ? own.code : '';
}
