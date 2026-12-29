import { escapeHtml, ddmmyyyy, slipNumber } from './format';

export interface SlipWeight { kg: number; at: string | null; by: string | null }
export interface Slip {
  slip_no: number; unit_name: string; type: string; supplier: string | null; material: string | null; invoice_no: string | null; invoice_date: string | null; arrival_at: string | null;
  vehicle_no: string; driver: string | null; seal_no: string | null; fat_pct: number | null; snf_pct: number | null; litres: number | null;
  tare: SlipWeight | null; gross: SlipWeight | null; date: string | null; shift: number | null; shift_incharge: string | null; net_kg: number | null;
}

/** A date or time stamp as the Indian date; a plain date stays as it is. */
const day = (v: string | null) => (v ? ddmmyyyy(v.length > 10 ? new Date(v).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : v) : '');
const clock = (v: string | null) => (v ? new Date(v).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).toUpperCase() : '');

/** The weighment slip page, laid out as the plant's printed slip. A figure not yet recorded is left as a dash. */
export function weighmentSlipHtml(s: Slip, logo: string): string {
  const v = (x: string | number | null | undefined) => escapeHtml(x == null || x === '' ? '-' : String(x));
  const pair = (label: string, value: string | number | null) => `<tr><th>${label}</th><td>: ${v(value)}</td></tr>`;
  const weight = (label: string, w: SlipWeight | null) => `<tr><th>${label}</th><td class="kg">${v(w?.kg)}</td><td>Kg</td><td>${v(day(w?.at ?? null))}</td><td>${v(clock(w?.at ?? null))}</td></tr>`;
  const namakkal = /namakkal/i.test(s.unit_name);
  const union = namakkal ? 'The Namakkal District Co-Operative Milk Producers Union Ltd.' : `AAVIN - ${escapeHtml(s.unit_name)}`;
  return `<!DOCTYPE html><html><head><title>Weighment slip ${slipNumber(s.slip_no)}</title><style>
    @page { size: A4 portrait; margin: 12mm; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 13px; color: #000; }
    .head { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #000; padding-bottom: 8px; }
    .head img { height: 46px; }
    .title { flex: 1; text-align: center; line-height: 1.6; }
    .title b { font-size: 17px; }
    .block { display: flex; justify-content: space-between; border-bottom: 1.5px solid #000; padding: 10px 24px; }
    table { border-collapse: collapse; }
    th { text-align: left; font-weight: 400; padding: 3px 14px 3px 0; white-space: nowrap; }
    td { padding: 3px 8px 3px 0; }
    .weights { display: flex; gap: 28px; border-bottom: 1.5px solid #000; padding: 12px 0; }
    .kg { text-align: right; min-width: 60px; }
    .net th, .net td { font-weight: 700; }
    .signs { display: flex; justify-content: space-between; margin-top: 70px; padding: 0 24px; }
  </style></head><body>
    <div class="head"><img src="${escapeHtml(logo)}" alt="Aavin" /><div class="title"><b>${union}</b>${namakkal ? '<br/>AAVIN AUTOMATED DAIRY PLANT<br/>Mohanur Main Road, Namakkal District- 635601' : ''}</div><img src="${escapeHtml(logo)}" alt="" /></div>
    <div class="block">
      <table>${pair('Ticket Number', slipNumber(s.slip_no))}${pair('Shift', s.shift)}${pair('Type', s.type)}${pair('Supplier Name', s.supplier)}${pair('Material Name', s.material)}</table>
      <table>${pair('Date', day(s.date))}${pair('Shift InCharge', s.shift_incharge)}</table>
    </div>
    <div class="block">
      <table>${pair('Invoice No', s.invoice_no)}${pair('Vehicle No', s.vehicle_no)}${pair('Driver', s.driver)}</table>
      <table>${pair('Invoice Date', day(s.invoice_date))}${pair('Arrival Date', day(s.arrival_at))}${pair('Seal No', s.seal_no)}</table>
    </div>
    <div class="weights">
      <table>${pair('Inv FAT%', s.fat_pct)}${pair('Inv SNF%', s.snf_pct)}${pair('Inv Lts', s.litres)}</table>
      <table>${weight('Loaded Weight', s.gross)}${weight('Empty Weight', s.tare)}<tr class="net"><th>Net Weight</th><td class="kg">${v(s.net_kg)}</td><td>Kg</td></tr></table>
    </div>
    <div class="signs"><span>Driver</span><span>Weighbridge operator</span><span>Shift InCharge</span></div>
  </body></html>`;
}
