import { DATE_RE, r2 } from './common';
/**
 * Milk receipt entry: the gate (or admin) types in the BMC's physical despatch note when the tanker arrives.
 * One note = one DC number, one tanker, one or more BMC lines (each with its own advice number), and litres per cell.
 */

export const CELL_KEYS = ['FC', 'MC', 'BC'] as const;
export type CellKey = (typeof CELL_KEYS)[number];

export interface ReceiptCellInput {
  cell_key?: unknown;
  quantity_litres?: unknown;
  fat_pct?: unknown;
  snf_pct?: unknown;
  temperature?: unknown;
  cob?: unknown;
  manhole_seal_no?: unknown;
  valve_seal_no?: unknown;
}

export interface ReceiptLineInput {
  bmc_id?: unknown;
  advice_no?: unknown;
  cells?: unknown;
  /** Only when correcting a trip that carries several DC numbers: the DC of this BMC's note. */
  dc_number?: unknown;
}

export interface ReceiptBody {
  dc_number?: unknown;
  tanker_number?: unknown;
  route_name?: unknown;
  driver_name?: unknown;
  driver_phone?: unknown;
  dispatch_date?: unknown;
  dispatch_time?: unknown;
  entry_date?: unknown;
  entry_time?: unknown;
  vehicle_status?: unknown;
  delay_reason?: unknown;
  outlet_seal_no?: unknown;
  milk_type?: unknown;
  lines?: unknown;
  client_request_id?: unknown;
}

export interface ReceiptLoading {
  cell_key: CellKey;
  quantity_litres: number;
  fat_pct: number | null;
  snf_pct: number | null;
  temperature: number | null;
  cob: 'Negative' | 'Positive' | null;
  manhole_seal_no: string | null;
  valve_seal_no: string | null;
}

export interface ReceiptLine {
  bmc_id: string;
  advice_no: string | null;
  dc_number?: string;
  loadings: ReceiptLoading[];
}

export interface ReceiptPlan {
  dc_number: string;
  tanker_number: string;
  route_name: string | null;
  driver_name: string;
  driver_phone: string | null;
  dispatch_date: string;
  /** Empty when the note does not show a dispatch time */
  dispatch_time: string;
  entry_date: string;
  entry_time: string;
  outlet_seal_no: string;
  milk_type: string | null;
  vehicle_status: 'Approved' | 'Alternate' | null;
  delay_reason: string | null;
  lines: ReceiptLine[];
  total_litres: number;
  weighted_fat: number | null;
  weighted_snf: number | null;
}

const TIME_RE = /^\d{1,2}:\d{2}\s*(AM|PM)$/i;
const text = (v: unknown) => (v == null ? '' : String(v).trim());

function optionalNumber(v: unknown, label: string, max: number): { value: number | null; error?: string } {
  if (v == null || String(v).trim() === '') return { value: null };
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) return { value: null, error: `${label} must be a number between 0 and ${max}` };
  return { value: n };
}

/** Validates and normalizes BMC loading lines (shared by initial receipt and adding remaining BMCs). */
export function planReceiptLines(rawLines: unknown, opts: { maxLines?: number } = {}): {
  error?: string;
  lines?: ReceiptLine[];
  total_litres?: number;
  weighted_fat?: number | null;
  weighted_snf?: number | null;
} {
  if (!Array.isArray(rawLines) || rawLines.length === 0) return { error: 'Add at least one BMC line' };
  const maxLines = opts.maxLines ?? 6;
  if (rawLines.length > maxLines) return { error: `A note can carry at most ${maxLines} BMCs` };

  const lines: ReceiptLine[] = [];
  const seen = new Set<string>();
  let total = 0;
  let fatLitres = 0;
  let snfLitres = 0;
  let fatBase = 0;
  let snfBase = 0;
  for (const [i, raw] of (rawLines as ReceiptLineInput[]).entries()) {
    const n = i + 1;
    const bmcId = text(raw?.bmc_id);
    if (!bmcId) return { error: `Line ${n}: choose the BMC` };
    if (!Array.isArray(raw.cells) || raw.cells.length === 0) return { error: `Line ${n}: enter the litres of at least one cell` };
    const loadings: ReceiptLoading[] = [];
    const cellsSeen = new Set<string>();
    for (const c of raw.cells as ReceiptCellInput[]) {
      const key = text(c?.cell_key).toUpperCase() as CellKey;
      if (!CELL_KEYS.includes(key)) return { error: `Line ${n}: unknown cell "${text(c?.cell_key)}"` };
      if (cellsSeen.has(key)) return { error: `Line ${n}: cell ${key} is entered twice` };
      cellsSeen.add(key);
      const litres = Number(c.quantity_litres);
      if (!Number.isFinite(litres) || litres <= 0) return { error: `Line ${n}, cell ${key}: litres must be greater than zero` };
      const fat = optionalNumber(c.fat_pct, 'Fat %', 15);
      const snf = optionalNumber(c.snf_pct, 'SNF %', 15);
      const temp = optionalNumber(c.temperature, 'Temperature', 100);
      const err = fat.error || snf.error || temp.error;
      if (err) return { error: `Line ${n}, cell ${key}: ${err}` };
      const cobText = text(c.cob);
      if (cobText && cobText !== 'Negative' && cobText !== 'Positive') return { error: `Line ${n}, cell ${key}: COB must be Negative or Positive` };
      loadings.push({
        cell_key: key,
        quantity_litres: r2(litres),
        fat_pct: fat.value,
        snf_pct: snf.value,
        temperature: temp.value,
        cob: (cobText || null) as ReceiptLoading['cob'],
        manhole_seal_no: text(c.manhole_seal_no).toUpperCase() || null,
        valve_seal_no: text(c.valve_seal_no).toUpperCase() || null,
      });
      total += litres;
      if (fat.value != null) { fatLitres += litres * fat.value; fatBase += litres; }
      if (snf.value != null) { snfLitres += litres * snf.value; snfBase += litres; }
    }
    // one BMC can appear only once per DC: its cells are all on its line
    const dc = text(raw.dc_number).toUpperCase();
    if (seen.has(`${bmcId}|${dc}`)) return { error: `Line ${n}: this BMC is already on the note` };
    seen.add(`${bmcId}|${dc}`);
    lines.push({ bmc_id: bmcId, advice_no: text(raw.advice_no).toUpperCase() || null, ...(dc ? { dc_number: dc } : {}), loadings });
  }
  return {
    lines,
    total_litres: r2(total),
    weighted_fat: fatBase > 0 ? Math.round((fatLitres / fatBase) * 100) / 100 : null,
    weighted_snf: snfBase > 0 ? Math.round((snfLitres / snfBase) * 100) / 100 : null,
  };
}

/** Checks the typed note and turns it into the shape the database function takes. */
export function planReceipt(body: ReceiptBody, opts: { arrival?: boolean } = {}): { error?: string; plan?: ReceiptPlan } {
  // a BMC sending its own note has no arrival yet (the gate records that later) but must say when it left
  const arrival = opts.arrival !== false;
  const dc = text(body.dc_number).toUpperCase();
  if (!dc) return { error: 'DC number is required' };
  const tanker = text(body.tanker_number).toUpperCase();
  if (!tanker) return { error: 'Tanker number is required' };
  const driver = text(body.driver_name);
  if (!driver) return { error: 'Driver name is required' };
  const seal = text(body.outlet_seal_no).toUpperCase();
  if (!seal) return { error: 'Outlet seal number is required' };

  const dispatchDate = text(body.dispatch_date);
  const entryDate = text(body.entry_date);
  if (!DATE_RE.test(dispatchDate)) return { error: 'Dispatch date is required' };
  if (arrival && !DATE_RE.test(entryDate)) return { error: 'Entry date is required' };
  const dispatchTime = text(body.dispatch_time);
  const entryTime = text(body.entry_time);
  if (dispatchTime && !TIME_RE.test(dispatchTime)) return { error: 'Dispatch time must look like 09:30 AM' };
  if (arrival && !TIME_RE.test(entryTime)) return { error: 'Entry time is required (for example 02:15 PM)' };
  if (!arrival && !dispatchTime) return { error: 'Dispatch time is required' };

  const linePlan = planReceiptLines(body.lines);
  if (linePlan.error || !linePlan.lines) return { error: linePlan.error };

  return {
    plan: {
      dc_number: dc,
      tanker_number: tanker,
      route_name: text(body.route_name) || null,
      driver_name: driver,
      driver_phone: text(body.driver_phone) || null,
      dispatch_date: dispatchDate,
      dispatch_time: dispatchTime.toUpperCase(),
      entry_date: entryDate,
      entry_time: entryTime.toUpperCase(),
      outlet_seal_no: seal,
      milk_type: text(body.milk_type) || null,
      vehicle_status: (['Approved', 'Alternate'].includes(text(body.vehicle_status)) ? text(body.vehicle_status) : null) as ReceiptPlan['vehicle_status'],
      delay_reason: text(body.delay_reason) || null,
      lines: linePlan.lines,
      total_litres: linePlan.total_litres!,
      weighted_fat: linePlan.weighted_fat ?? null,
      weighted_snf: linePlan.weighted_snf ?? null,
    },
  };
}

function minutesOf(date: string, time: string): number | null {
  const m = time.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m || !DATE_RE.test(date)) return null;
  let h = Number(m[1]);
  if (m[3].toUpperCase() === 'PM' && h < 12) h += 12;
  if (m[3].toUpperCase() === 'AM' && h === 12) h = 0;
  return Date.parse(`${date}T00:00:00Z`) / 60000 + h * 60 + Number(m[2]);
}

/** Time between dispatch and entry as "HH.MM" (00.00 when the entry is not after the dispatch). */
export function receiptTimeDiff(dispatchDate: string, dispatchTime: string, entryDate: string, entryTime: string): string {
  const a = minutesOf(dispatchDate, dispatchTime);
  const b = minutesOf(entryDate, entryTime);
  if (a == null || b == null || b <= a) return '00.00';
  const total = Math.floor(b - a);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}.${String(total % 60).padStart(2, '0')}`;
}
