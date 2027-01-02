import api from './api';

export interface SellingRateRule {
  id?: string;
  rate_per_litre: number;
  effective_from: string; // YYYY-MM-DD
  note?: string;
  created_at?: string;
}

export interface StageTimeLimits {
  vehicle_entered: number;
  gross_weight: number;
  qc_completed: number;
  unloaded: number;
  tare_weight: number;
  cip_completed: number;
  vehicle_exit: number;
}

export interface DairyUnitSettings {
  dairy_unit_id?: string;
  rate_base: number;
  rate_fat_coeff: number;
  rate_snf_coeff: number;
  fat_min: number;
  fat_max: number;
  fat_benchmark: number;
  snf_min: number;
  snf_max: number;
  snf_benchmark: number;
  rejection_warn_pct: number;
  rejection_danger_pct: number;
  rejection_payment_rule: 'net' | 'gross';
  edit_lock_hours: number;
  show_unit_profit: boolean;
  destinations: string[];
  locations: string[];
  stage_time_limits_min: StageTimeLimits;
  transit_loss_warn_pct: number;
  transit_loss_danger_pct: number;
  net_weight_diff_threshold_kg: number;
  quality_drop_threshold_fat: number;
  quality_drop_threshold_snf: number;
  milk_density_kg_per_litre: number;
  auto_refresh_interval_sec: number;
}

export const DEFAULT_STAGE_TIME_LIMITS: StageTimeLimits = {
  vehicle_entered: 15,
  gross_weight: 15,
  qc_completed: 30,
  unloaded: 45,
  tare_weight: 15,
  cip_completed: 30,
  vehicle_exit: 15,
};

export const DEFAULT_SELLING_RATE = 52;

export const DEFAULT_DAIRY_UNIT_SETTINGS: DairyUnitSettings = {
  rate_base: 0,
  rate_fat_coeff: 3.5,
  rate_snf_coeff: 1.8,
  fat_min: 3.5,
  fat_max: 8.5,
  fat_benchmark: 4.0,
  snf_min: 7.0,
  snf_max: 9.5,
  snf_benchmark: 8.2,
  rejection_warn_pct: 5.0,
  rejection_danger_pct: 10.0,
  rejection_payment_rule: 'net',
  edit_lock_hours: 24,
  show_unit_profit: false,
  destinations: ['Namakkal Dairy', 'Namakkal Chilling Plant', 'Erode Dairy', 'Coimbatore Main Dairy'],
  locations: [
    'Rasipuram',
    'Namakkal',
    'Tiruchengode',
    'Paramathi Velur',
    'Sendamangalam',
    'Kolli Hills',
    'Komarapalayam',
    'Mohanur',
    'Vennandur',
    'Puduchatram',
    'Other',
  ],
  stage_time_limits_min: { ...DEFAULT_STAGE_TIME_LIMITS },
  transit_loss_warn_pct: 0.5,
  transit_loss_danger_pct: 1.5,
  net_weight_diff_threshold_kg: 50.0,
  quality_drop_threshold_fat: 0.20,
  quality_drop_threshold_snf: 0.20,
  milk_density_kg_per_litre: 1.030,
  auto_refresh_interval_sec: 30,
};

/** Format currency in Indian numbering with negative sign placed before ₹ (e.g. -₹1,930, ₹1,25,000). */
export function formatINR(value: number, options?: { showPlus?: boolean; maximumFractionDigits?: number }): string {
  const safe = Math.abs(value) < 0.005 ? 0 : value;
  const maxDecimals = options?.maximumFractionDigits ?? 2;
  const formatted = Math.abs(safe).toLocaleString('en-IN', { maximumFractionDigits: maxDecimals });
  if (safe < 0) return `-₹${formatted}`;
  if (safe > 0 && options?.showPlus) return `+₹${formatted}`;
  return `₹${formatted}`;
}

/** Format compact currency ticks for chart axes (e.g. ₹0, ₹2k, ₹4k, -₹3k, ₹1.2L). */
export function formatCompactINR(value: number): string {
  const safe = Math.abs(value) < 0.005 ? 0 : value;
  if (safe === 0) return '₹0';
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);

  if (abs >= 100000) {
    const lakhs = abs / 100000;
    const text = Number.isInteger(lakhs) ? lakhs.toFixed(0) : lakhs.toFixed(1).replace(/\.0$/, '');
    return `${sign}₹${text}L`;
  }
  if (abs >= 1000) {
    const thousands = abs / 1000;
    const text = Number.isInteger(thousands) ? thousands.toFixed(0) : thousands.toFixed(1).replace(/\.0$/, '');
    return `${sign}₹${text}k`;
  }
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

/** Format YYYY-MM-DD (or ISO timestamp) strictly as dd-mm-yyyy everywhere. */
/** YYYY-MM-DD → DD/MM/YYYY (slashes, as printed on the statements). */
export const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function formatDateDDMMYYYY(input?: string | null): string {
  if (!input) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(input.trim());
  if (!m) return input;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** Format ISO timestamp in dd-mm-yyyy, hh:mm AM/PM (IST). */
export function formatDateTimeDDMMYYYY(input?: string | null): string {
  if (!input) return '—';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return formatDateDDMMYYYY(input);
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  const day = String(ist.getUTCDate()).padStart(2, '0');
  const mon = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const yr = ist.getUTCFullYear();
  let hr = ist.getUTCHours();
  const min = String(ist.getUTCMinutes()).padStart(2, '0');
  const ampm = hr >= 12 ? 'PM' : 'AM';
  hr = hr % 12 || 12;
  return `${day}-${mon}-${yr} ${String(hr).padStart(2, '0')}:${min} ${ampm}`;
}

/** Backward-compatible aliases ensuring dd-mm-yyyy is used consistently on charts & tooltips. */
export function formatShortDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  return `${m[3]}-${m[2]}`;
}

/** Format Fat % or SNF % always to 2 decimal places (e.g. 4.50, 8.20). */
export function formatFatSnf(value: number | string | null | undefined, withPct = false): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return withPct ? '0.00%' : '0.00';
  return `${num.toFixed(2)}${withPct ? '%' : ''}`;
}

/** Format volume in Indian numbering with 1–2 decimals + Lit suffix (e.g. 1,250.5 Lit). */
export function formatLitres(value: number, maximumFractionDigits = 2): string {
  const safe = Math.abs(value) < 0.005 ? 0 : value;
  return `${safe.toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits })} Lit`;
}

/** Calculate per-litre rate from configurable dairy unit chart formula. */
export function calcRateFromChart(
  fatPct: number,
  snfPct: number,
  settings: Pick<DairyUnitSettings, 'rate_base' | 'rate_fat_coeff' | 'rate_snf_coeff'> = DEFAULT_DAIRY_UNIT_SETTINGS,
): number {
  const rate =
    Number(settings.rate_base) +
    fatPct * Number(settings.rate_fat_coeff) +
    snfPct * Number(settings.rate_snf_coeff);
  return +Math.max(0, rate).toFixed(2);
}

/** Resolve active dairy unit selling rate for a given entry date (YYYY-MM-DD). */
export function getEffectiveSellingRate(
  entryDate: string,
  history: ReadonlyArray<Pick<SellingRateRule, 'rate_per_litre' | 'effective_from'>>,
  fallbackRate = DEFAULT_SELLING_RATE,
): number {
  if (!history || history.length === 0) return fallbackRate;
  const sorted = [...history].sort((a, b) => b.effective_from.localeCompare(a.effective_from));
  const match = sorted.find(r => r.effective_from <= entryDate);
  return match ? Number(match.rate_per_litre) : Number(sorted[sorted.length - 1]?.rate_per_litre ?? fallbackRate);
}

/** Validate & normalize Indian mobile phone numbers (+91 XXXXX XXXXX). Returns null if invalid. */
/** Keeps digits only, at most 10 (for mobile number inputs). */
export const mobile10 = (raw: string): string => raw.replace(/\D/g, '').slice(0, 10);

export function normalizeIndianPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91')
    ? digits.slice(2)
    : digits.length === 11 && digits.startsWith('0')
      ? digits.slice(1)
      : digits;
  if (!/^[6-9]\d{9}$/.test(ten)) return null;
  return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
}

/** Today's calendar date in local timezone (YYYY-MM-DD). */
export function getShiftDateIso(d: Date = new Date()): string {
  return getLocalTodayIso(new Date(d.getTime() - 6 * 3600 * 1000)); // one shift a day, 6 AM to 6 AM
}

export function getLocalTodayIso(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/** Download a binary file via authenticated API request and honor server Content-Disposition filename. */
export async function triggerBlobDownload(
  endpoint: string,
  params: Record<string, string | undefined>,
  fallbackFilename: string,
): Promise<void> {
  const cleanParams: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') cleanParams[k] = v;
  }

  const res = await api.get(endpoint, { params: cleanParams, responseType: 'blob' });
  const disp = String(res.headers['content-disposition'] || '');
  const match = /filename="?([^";]+)"?/i.exec(disp);
  const filename = match?.[1] || fallbackFilename;

  const blob = new Blob([res.data], { type: String(res.headers['content-type'] || 'application/octet-stream') });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Indian-grouped number with a fixed number of decimals; '-' when there is no value. */
export function formatNumber(v: number | null | undefined, dp = 0): string {
  return v == null ? '-' : Number(v).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Text made safe to place inside HTML built as a string (print windows): `<b>` prints as text, not markup. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

/**
 * Opens a PDF from the API in a new tab, to read before downloading. The tab is opened right away (inside the click),
 * so the browser's popup blocker lets it through; the content is always treated as a PDF.
 */
export async function viewPdfInTab(endpoint: string, params: Record<string, string> = {}): Promise<void> {
  const tab = window.open('', '_blank');
  if (!tab) throw new Error('Allow pop-ups for this site to view the report.');
  try {
    const res = await api.get(endpoint, { params, responseType: 'blob' });
    const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
    tab.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
  } catch (err) {
    tab.close();
    throw err;
  }
}

/** The clock as the weighbridge forms show it: hour and minute (HH:MM, 12 hour) with AM / PM. */
export function clock12Now(d: Date = new Date()): { time: string; ampm: 'AM' | 'PM' } {
  const h = d.getHours();
  return { time: `${String(h % 12 || 12).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, ampm: h >= 12 ? 'PM' : 'AM' };
}
/** "02:35" + "PM" -> "14:35" (24 hour, for the server); '' when the time is not a valid 12-hour time. */
export function clock24(time: string, ampm: string): string {
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(time.trim());
  if (!m) return '';
  const h = Number(m[1]); const min = Number(m[2]);
  if (h < 1 || h > 12 || min > 59) return '';
  return `${String((h % 12) + (ampm === 'PM' ? 12 : 0)).padStart(2, '0')}:${m[2]}`;
}

/** Clock time in India, always 12-hour, whatever the phone's own clock setting is. */
export function formatTime12(at: Date | string): string {
  return new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).toUpperCase();
}

/** True when a loss is more than the norm: `loss` as a percentage of `base`, read to two decimals, is below -`normPct`. Give base 100 for a figure that already is a percentage. */
export const beyondNorm = (loss: unknown, base: unknown, normPct: number) =>
  typeof loss === 'number' && typeof base === 'number' && base > 0 && Math.round((loss / base) * 10000) / 100 < -normPct;

/** Text of a CSV file; cells that a spreadsheet would read as a formula are kept as text. */
export function toCsv(rows: Array<Array<string | number>>): string {
  const cell = (v: string | number) => {
    const text = String(v);
    const safe = typeof v === 'string' && /^[=+\-@]/.test(text) ? `'${text}` : text;
    return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\n');
}

/** Saves text made in the browser as a file. */
export function triggerTextDownload(text: string, filename: string, type: string): void {
  // the byte-order mark makes Excel read the file as UTF-8
  const url = URL.createObjectURL(new Blob(['\uFEFF', text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** A weighment slip (ticket) number as printed: WB-001. */
export const slipNumber = (no: number) => `WB-${String(no).padStart(3, '0')}`;
