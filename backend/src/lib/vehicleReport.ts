import ExcelJS from 'exceljs';
import { supabase } from '../supabase';
import { chunk, fetchAllPages } from './paging';
import { num, r3 } from './common';
import type { Row } from './json';
import { DEFAULT_NORMS } from './normDefs';
import { getNorms } from './unitNorms';
import type { Norms } from './normDefs';

/** The marketing sheet's figures come from the dairy's norms: empty tray weight (CRT.WT), full tray weight (milk qty per crate) and where the day shift ends. */
export type SheetNorms = Pick<Norms, 'vehicle_crate_kg' | 'vehicle_tray_kg' | 'vehicle_day_shift_end_hour'>;

export interface MarketingRow {
  shift: 'DAY' | 'NIGHT'; vehicle_no: string; route: string; crates: number; crate_kg: number; empty_kg: number; load_kg: number; nett_kg: number; milk_kg: number; diff_kg: number; ticket_no: string; signed_by: string;
}
export interface TankerRow {
  time: string; tanker_no: string; direction: 'REC' | 'DIS'; milk_type: string; bmc: string; invoice_no: string; invoice_qty: number; load_kg: number; empty_kg: number; nett_kg: number; ticket_no: string; signed_by: string;
}
export interface VehicleReport { date: string; title: string; marketing: MarketingRow[]; tankers: TankerRow[]; norms?: SheetNorms }

const istParts = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000);
  return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours(), minute: d.getUTCMinutes() };
};
/** 14:35 -> "02.35PM" (the form used in the tanker weighment sheet) */
export const clock = (iso: string) => {
  const { hour, minute } = istParts(iso);
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(h).padStart(2, '0')}.${String(minute).padStart(2, '0')}${hour < 12 ? 'AM' : 'PM'}`;
};
/** The shift sheet a dispatch belongs to: from 6 AM to the day shift end (12 noon as standard) is DAY, after that NIGHT. */
export const shiftOf = (iso: string, dayEndHour: number = DEFAULT_NORMS.vehicle_day_shift_end_hour): 'DAY' | 'NIGHT' => (istParts(iso).hour < dayEndHour ? 'DAY' : 'NIGHT');
/** 12 -> "12PM", 13 -> "1PM" (the shift headings of the sheet) */
const hourText = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'AM' : 'PM'}`;

/** One marketing vehicle line, with the sheet's own formulas: crate weight, nett = load - empty, milk = crates x full tray weight, diff = nett - milk. */
export function marketingRow(t: { shift: 'DAY' | 'NIGHT'; vehicle_no: string; route: string; crates: number; empty_kg: number; load_kg: number; ticket_no: string; signed_by: string }, n: SheetNorms = DEFAULT_NORMS): MarketingRow {
  const nett = r3(t.load_kg - t.empty_kg);
  const milk = r3(t.crates * n.vehicle_tray_kg);
  return { ...t, crate_kg: r3(t.crates * n.vehicle_crate_kg), nett_kg: nett, milk_kg: milk, diff_kg: r3(nett - milk) };
}

/** Dispatch vehicles of the unit that were weighed out on `date`, as the marketing sheet lines (day shift first). */
async function marketingRows(unit: string, date: string, n: SheetNorms): Promise<MarketingRow[]> {
  const from = new Date(`${date}T00:00:00+05:30`).toISOString();
  const to = new Date(`${date}T23:59:59.999+05:30`).toISOString();
  const { data, error } = await supabase.from('mfg_vehicle_trips').select('*').eq('dairy_unit_id', unit).eq('direction', 'dispatch').in('stage', ['second_weighed', 'out']).gte('gross_at', from).lte('gross_at', to).order('gross_at');
  if (error) throw new Error(error.message);
  const rows = (data ?? []).map((t: Row) => marketingRow({
    shift: shiftOf(String(t.gross_at), n.vehicle_day_shift_end_hour), vehicle_no: String(t.vehicle_no), route: String(t.party ?? ''), crates: Number(t.crates ?? 0), empty_kg: num(t.tare_kg), load_kg: num(t.gross_kg),
    ticket_no: String(t.trip_no ?? ''), signed_by: String(t.signed_by ?? ''),
  }, n));
  return [...rows.filter((r) => r.shift === 'DAY'), ...rows.filter((r) => r.shift === 'NIGHT')];
}

/** Raw milk tankers weighed in on `date` (gate gross weighment): BMC, invoice, load / empty / nett weight. */
async function tankerRows(unit: string, date: string): Promise<TankerRow[]> {
  const from = new Date(`${date}T00:00:00+05:30`).toISOString();
  const to = new Date(`${date}T23:59:59.999+05:30`).toISOString();
  const stages = await fetchAllPages<{ trip_id: number | string; done_at: string; done_by_name: string | null }>((a, b) =>
    supabase.from('trip_stages').select('trip_id, done_at, done_by_name, tanker_trips!inner(dairy_unit_id, status)').eq('stage_key', 'gross_weight').eq('status', 'done')
      .eq('tanker_trips.dairy_unit_id', unit).neq('tanker_trips.status', 'cancelled').gte('done_at', from).lte('done_at', to).order('done_at').range(a, b) as never);
  if (stages.error) throw new Error(stages.error.message);
  const out: TankerRow[] = [];
  for (const part of chunk((stages.data ?? []).map((s) => String(s.trip_id)))) {
    const [trips, loads] = await Promise.all([
      supabase.from('tanker_trips').select('id, tanker_id, gross_weight_kg, tare_weight_kg, loaded_litres, tankers(vehicle_number)').in('id', part),
      supabase.from('trip_loadings').select('trip_id, dc_number, quantity_litres, bmcs(name)').in('trip_id', part),
    ]);
    if (trips.error) throw new Error(trips.error.message);
    if (loads.error) throw new Error(loads.error.message);
    for (const st of (stages.data ?? []).filter((s) => part.includes(String(s.trip_id)))) {
      const t = (trips.data ?? []).find((x) => String(x.id) === String(st.trip_id)) as Row | undefined;
      if (!t) continue;
      const ls = (loads.data ?? []).filter((l) => String(l.trip_id) === String(st.trip_id)) as Row[];
      const one = <T,>(v: T | T[] | null | undefined) => (Array.isArray(v) ? v[0] : v);
      const bmcNames = [...new Set(ls.map((l) => String((one(l.bmcs as { name?: string } | Array<{ name?: string }>) as { name?: string } | undefined)?.name ?? '')).filter(Boolean))];
      const dcs = [...new Set(ls.map((l) => String(l.dc_number ?? '')).filter(Boolean))];
      const gross = num(t.gross_weight_kg); const tare = num(t.tare_weight_kg);
      out.push({
        time: clock(st.done_at), tanker_no: String((one(t.tankers as { vehicle_number?: string } | Array<{ vehicle_number?: string }>) as { vehicle_number?: string } | undefined)?.vehicle_number ?? ''), direction: 'REC', milk_type: 'RAW MILK',
        bmc: bmcNames.join(' + '), invoice_no: dcs.join(', '), invoice_qty: ls.reduce((a, l) => a + num(l.quantity_litres), 0) || num(t.loaded_litres), load_kg: gross, empty_kg: tare, nett_kg: gross > 0 && tare > 0 ? r3(gross - tare) : 0,
        ticket_no: '', signed_by: String(st.done_by_name ?? ''),
      });
    }
  }
  return out.sort((a, b) => a.time.localeCompare(b.time));
}

export async function loadVehicleReport(unit: string, date: string): Promise<VehicleReport> {
  const norms = await getNorms(unit);
  const [{ data: u }, marketing, tankers] = await Promise.all([supabase.from('dairy_units').select('name').eq('id', unit).maybeSingle(), marketingRows(unit, date, norms), tankerRows(unit, date)]);
  return { date, title: `NDCMPU LTD-${String(u?.name ?? '').toUpperCase()}`, marketing, tankers, norms };
}

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const BORDER: Partial<ExcelJS.Borders> = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
const frame = (ws: ExcelJS.Worksheet, r1: number, r2: number, cols: number) => {
  for (let r = r1; r <= r2; r++) for (let c = 1; c <= cols; c++) { const cell = ws.getCell(r, c); cell.border = BORDER; cell.alignment = { vertical: 'middle', horizontal: c <= 4 && r > r1 ? 'left' : 'center', wrapText: true }; }
};

/** The two sheets of the marketing / tanker weighment report, laid out like the plant's own workbook (formulas included). */
export async function buildVehicleReportWorkbook(rep: VehicleReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const n: SheetNorms = rep.norms ?? DEFAULT_NORMS;
  const date = dmy(rep.date);
  const mk = wb.addWorksheet(`MKT SHEETS ${rep.date.slice(8, 10)}-${rep.date.slice(5, 7)}-${rep.date.slice(0, 4)}`);
  [6, 16, 16, 24, 11, 10, 10, 10, 10, 14, 9, 9, 20].forEach((w, i) => { mk.getColumn(i + 1).width = w; });
  const head = ['S.NO', '', 'VEHICLE NO', 'ROUTE NAME', 'NO OF CRT', 'CRT.WT', 'EMPTY WT', 'LOAD WT', 'NETT WT', 'MILK QTY  WT-KG', 'DIFF', 'TKT NO', 'NAME&SIGN'];
  let row = 2;
  for (const [shift, label] of [['DAY', `SHIFT(6AM-${hourText(n.vehicle_day_shift_end_hour)})`], ['NIGHT', `SHIFT(${n.vehicle_day_shift_end_hour % 12 === 0 ? 12 : n.vehicle_day_shift_end_hour % 12}:01${n.vehicle_day_shift_end_hour < 12 ? 'AM' : 'PM'} -ABOVE)`]] as const) {
    const lines = rep.marketing.filter((m) => m.shift === shift);
    mk.getRow(row).values = ['DATE', date, '', 'SACHET MILK', `${rep.title} `];
    mk.mergeCells(row, 2, row, 3); mk.mergeCells(row, 5, row, 13);
    mk.getRow(row + 1).values = head.map((h, i) => (i === 1 ? label : h));
    const first = row + 2;
    lines.forEach((m, i) => {
      const r = first + i;
      mk.getRow(r).values = [i + 1, shift, m.vehicle_no, m.route, m.crates, { formula: `E${r}*${n.vehicle_crate_kg}`, result: m.crate_kg }, m.empty_kg, m.load_kg, { formula: `H${r}-G${r}`, result: m.nett_kg }, { formula: `E${r}*${n.vehicle_tray_kg}`, result: m.milk_kg }, { formula: `I${r}-J${r}`, result: m.diff_kg }, m.ticket_no ? m.ticket_no : '', m.signed_by];
    });
    const last = first + Math.max(lines.length, 1) - 1;
    const tot = last + 1;
    const sum = (c: string, k: (m: MarketingRow) => number) => ({ formula: `SUM(${c}${first}:${c}${last})`, result: r3(lines.reduce((a, m) => a + k(m), 0)) });
    mk.getRow(tot).values = ['TOTAL', '', '', '', sum('E', (m) => m.crates), sum('F', (m) => m.crate_kg), '', '', sum('I', (m) => m.nett_kg), sum('J', (m) => m.milk_kg), sum('K', (m) => m.diff_kg)];
    mk.mergeCells(tot, 1, tot, 4);
    frame(mk, row, tot, 13);
    mk.getRow(row).font = { bold: true }; mk.getRow(row + 1).font = { bold: true }; mk.getRow(tot).font = { bold: true };
    row = tot + 2;
  }

  const tk = wb.addWorksheet(`${rep.date.slice(8, 10)}-${rep.date.slice(5, 7)}-${rep.date.slice(0, 4)} TANKER`);
  [6, 12, 10, 16, 8, 14, 24, 12, 12, 10, 10, 10, 9, 18].forEach((w, i) => { tk.getColumn(i + 1).width = w; });
  tk.getRow(2).values = ['TANKER  WEIGHMENT REPORT']; tk.mergeCells(2, 1, 2, 14);
  tk.getRow(3).values = ['DATE', date, 'RAW MILK', '', `${rep.title} `]; tk.mergeCells(3, 3, 3, 4); tk.mergeCells(3, 5, 3, 14);
  tk.getRow(4).values = ['S.NO', 'DATE', 'TIME', 'TANKER NO ', 'REC/DIS', 'TYPE OF MILK', 'BMC/CC', 'INVOICE NO', 'INVOICE QTY', 'LOAD WT', 'EMPTY WT', 'NETT  WT', 'TKT NO', 'NAME & SIGN'];
  rep.tankers.forEach((t, i) => {
    const r = 5 + i;
    tk.getRow(r).values = [i + 1, date, t.time, t.tanker_no, t.direction, t.milk_type, t.bmc, t.invoice_no, t.invoice_qty, t.load_kg, t.empty_kg || '', { formula: `J${r}-K${r}`, result: t.nett_kg }, t.ticket_no, t.signed_by];
  });
  const end = 5 + Math.max(rep.tankers.length, 1) - 1;
  tk.getRow(end + 1).values = ['TOTAL', '', '', '', '', '', '', '', { formula: `SUM(I5:I${end})`, result: r3(rep.tankers.reduce((a, t) => a + t.invoice_qty, 0)) }, '', '', { formula: `SUM(L5:L${end})`, result: r3(rep.tankers.reduce((a, t) => a + t.nett_kg, 0)) }];
  tk.mergeCells(end + 1, 1, end + 1, 8);
  frame(tk, 2, end + 1, 14);
  [2, 3, 4, end + 1].forEach((r) => { tk.getRow(r).font = { bold: true }; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
