import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import type { Slip, Weight } from './weighmentSlip';

/** The downloadable weighment slip: one slip on an A4 page, laid out like the printed one. */
const PAGE_W = 595;
const LEFT = 34;
const RIGHT = PAGE_W - 34;

const show = (v: string | number | null | undefined) => (v == null || v === '' ? '-' : String(v));
const ist = (at: string) => new Date(new Date(at).getTime() + 330 * 60_000).toISOString();
/** A time stamp as the Indian date (dd/mm/yyyy); a plain date stays the day it names. */
const day = (v: string | null) => (v ? (v.length > 10 ? ist(v) : v).slice(0, 10).split('-').reverse().join('/') : '');
const clock = (v: string | null) => {
  if (!v) return '';
  const [h, m, s] = ist(v).slice(11, 19).split(':');
  return `${String(Number(h) % 12 || 12).padStart(2, '0')}:${m}:${s} ${Number(h) < 12 ? 'AM' : 'PM'}`;
};

export function buildWeighmentSlipPdf(slip: Slip): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const text = (s: string, x: number, y: number, width: number, align: 'left' | 'center' | 'right' = 'left', bold = false, size = 10) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor('#000').text(s, x, y, { width, align, lineBreak: false, ellipsis: true });
    };
    const rule = (y: number, width = 1) => doc.lineWidth(width).moveTo(LEFT, y).lineTo(RIGHT, y).stroke('#000');
    const pairs = (rows: [string, string | number | null][], x: number, y: number, label: number, value: number) =>
      rows.forEach(([k, v], i) => { text(k, x, y + i * 18, label); text(`: ${show(v)}`, x + label, y + i * 18, value); });

    const logo = [path.resolve(__dirname, '../assets/aavin-logo.png'), path.resolve(__dirname, '../../src/assets/aavin-logo.png')].find((p) => fs.existsSync(p));
    if (logo) { doc.image(logo, LEFT, 36, { width: 62, height: 34 }); doc.image(logo, RIGHT - 62, 36, { width: 62, height: 34 }); }

    const namakkal = /namakkal/i.test(slip.unit_name);
    text(namakkal ? 'The Namakkal District Co-Operative Milk Producers Union Ltd.' : `AAVIN - ${slip.unit_name}`, LEFT + 66, 36, RIGHT - LEFT - 132, 'center', true, 11.5);
    if (namakkal) {
      text('AAVIN AUTOMATED DAIRY PLANT', LEFT, 55, RIGHT - LEFT, 'center');
      text('Mohanur Main Road, Namakkal District- 635601', LEFT, 70, RIGHT - LEFT, 'center');
    }
    rule(90, 1.5);

    pairs([['Ticket Number', slip.slip_no], ['Shift', slip.shift], ['Type', slip.type], ['Supplier Name', slip.supplier], ['Material Name', slip.material]], LEFT + 14, 104, 92, 220);
    pairs([['Date', day(slip.date)], ['Shift InCharge', slip.shift_incharge]], 364, 104, 80, 110);
    rule(198);
    pairs([['Invoice No', slip.invoice_no], ['Vehicle No', slip.vehicle_no], ['Driver', slip.driver]], LEFT + 14, 210, 92, 220);
    pairs([['Invoice Date', day(slip.invoice_date)], ['Arrival Date', day(slip.arrival_at)], ['Seal No', slip.seal_no]], 364, 210, 80, 110);
    rule(268);

    pairs([['Inv FAT%', slip.fat_pct], ['Inv SNF%', slip.snf_pct], ['Inv Lts', slip.litres]], LEFT, 280, 52, 56);
    const weight = (label: string, w: Weight | null, y: number) => {
      text(label, 162, y, 90);
      text(show(w?.kg), 252, y, 50, 'right');
      text('Kg', 308, y, 16);
      text(day(w?.at ?? null), 338, y, 66);
      text(clock(w?.at ?? null), 410, y, 90);
    };
    weight('Loaded Weight', slip.gross, 280);
    weight('Empty Weight', slip.tare, 298);
    text('Net Weight', 162, 316, 90, 'left', true);
    text(show(slip.net_kg), 252, 316, 50, 'right', true);
    text('Kg', 308, 316, 16, 'left', true);
    rule(336);

    text('Driver', LEFT + 14, 400, 100);
    text('Weighbridge operator', LEFT, 400, RIGHT - LEFT, 'center');
    text('Shift InCharge', RIGHT - 114, 400, 100, 'right');
    doc.end();
  });
}
