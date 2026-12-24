import { gatePassHtml } from './gatePassPrint';
import { formatDateDDMMYYYY } from './format';
import aavinLogo from '../assets/aavin-logo.png';
import gatePassWatermark from '../assets/gatepass-watermark.jpg';

export interface PassTrip {
  vehicle_no: string; party: string | null; purpose: string | null; gate_pass_no: string | null; gate_pass_at: string | null; gate_pass_by: string | null;
  items: Array<{ product: string; qty: number; uom: string; trays: number | null }>;
}
const DEPTS = ['Stores', 'CC', 'TPT', 'ADM', 'Lab', 'P&I', 'DG', 'QC', 'Engg', 'Marketing'] as const;
const num = (v: number) => (Math.round(v * 100) / 100).toLocaleString('en-IN');

/** What a loaded line is called on the pass: trays with the pouches or litres in them, or the plain quantity. */
export const passQuantity = (i: PassTrip['items'][number]) =>
  i.trays != null ? `${i.trays} trays (${num(i.qty)} ${i.uom === 'l' ? 'L' : 'pouches'})` : `${num(i.qty)} ${i.uom === 'nos' ? 'Nos' : i.uom === 'l' ? 'L' : 'KG'}`;

/** Prints the gate pass of a vehicle trip (3 copies on one A4, same voucher as the tanker's). */
export function printVehicleGatePass(trip: PassTrip): void {
  const at = trip.gate_pass_at ? new Date(trip.gate_pass_at) : new Date();
  const passData = {
    gate_pass_no: trip.gate_pass_no,
    date: formatDateDDMMYYYY(at.toISOString().slice(0, 10)),
    time: at.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
    rows: trip.items.map((i) => ({ item: i.product, quantity: passQuantity(i), purpose: trip.purpose || 'MARKETING', whether_returnable: 'Non-returnable' })),
    to_whom_issued: trip.party || 'Marketing route',
    issued_by: 'Marketing',
    vehicle_no: trip.vehicle_no,
    issuing_officer: trip.gate_pass_by || '',
    received_by: 'Driver',
    security_officer: 'Security Staff',
  };
  document.getElementById('gate-pass-print-frame')?.remove();
  const iframe = document.createElement('iframe');
  iframe.id = 'gate-pass-print-frame';
  iframe.setAttribute('style', 'position:fixed;visibility:hidden;height:0;width:0;left:-9999px;border:none;');
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(gatePassHtml(passData, DEPTS, aavinLogo, gatePassWatermark));
  doc.close();
  setTimeout(() => {
    try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); } catch { window.print(); } finally { setTimeout(() => iframe.remove(), 2000); }
  }, 200);
}
