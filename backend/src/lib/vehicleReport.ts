import ExcelJS from 'exceljs';
import { supabase } from '../supabase';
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
export interface VehicleReport { date: string; title: string; marketing: MarketingRow[]; norms?: SheetNorms }

const istParts = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000);
  return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours(), minute: d.getUTCMinutes() };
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

export async function loadVehicleReport(unit: string, date: string): Promise<VehicleReport> {
  const norms = await getNorms(unit);
  const [{ data: u }, marketing] = await Promise.all([supabase.from('dairy_units').select('name').eq('id', unit).maybeSingle(), marketingRows(unit, date, norms)]);
  return { date, title: `NDCMPU LTD-${String(u?.name ?? '').toUpperCase()}`, marketing, norms };
}

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const BORDER: Partial<ExcelJS.Borders> = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
const frame = (ws: ExcelJS.Worksheet, r1: number, r2: number, cols: number) => {
  for (let r = r1; r <= r2; r++) for (let c = 1; c <= cols; c++) { const cell = ws.getCell(r, c); cell.border = BORDER; cell.alignment = { vertical: 'middle', horizontal: c <= 4 && r > r1 ? 'left' : 'center', wrapText: true }; }
};

/** The marketing vehicle weighment report, laid out like the plant's own sheet (formulas included). */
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

  return Buffer.from(await wb.xlsx.writeBuffer());
}
