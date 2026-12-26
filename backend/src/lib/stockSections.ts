/**
 * The parts of the stock statement as separate reports: bulk milk sale, sachet sale, conversion and conversion receipt.
 * Read from what is already recorded, so nothing is entered twice. Pure functions.
 */
import ExcelJS from 'exceljs';
import { specificGravity } from './prepChart';
import { STOCK_ENTRY_TYPES } from './stockEntryTypes';
import { ddmmyyyy, r3 } from './common';

export interface SectionProduct { id: number; code: string; name: string; unit: string; kind: string }
export interface Move { id: number; entry_date: string; product_id: number; movement_type: string; doc_type: string | null; doc_id: number | null; qty_kg: number; qty_l: number | null; qty_nos: number | null; kg_fat: number; kg_snf: number; note: string | null }
export interface Sent { date: string; destination: string; product: string; vehicle: string; dc_number: string; litres: number; fat_pct: number; snf_pct: number; mode: string; status: string; from: 'Dairy' | 'BMC' }

export interface MilkLine { date: string; from: string; destination: string; product: string; vehicle: string; dc_number: string; qty: number; unit: string; fat_pct: number; snf_pct: number; kg_fat: number; kg_snf: number }
export interface SachetLine { date: string; product: string; nos: number; litres: number }
export interface ReceiptLine { id: number; date: string; product: string; qty: number; unit: string; kg: number; kg_fat: number; kg_snf: number; note: string; cancelled: boolean }
export interface Sections { bulk: MilkLine[]; sachet: SachetLine[]; conversion: MilkLine[]; receipts: ReceiptLine[] }

/** Litres in one pouch, read from the product's name ("Delite 500 ml Pouch", "FCM 1 L Pouch"); 0 when it has none. */
export function packLitres(name: string): number {
  const m = /([\d.]+)\s*(ml|l|lit)\b/i.exec(name);
  if (!m) return 0;
  return m[2].toLowerCase() === 'ml' ? Number(m[1]) / 1000 : Number(m[1]);
}

export function stockSections(moves: Move[], sent: Sent[], products: SectionProduct[]): Sections {
  const byId = new Map(products.map((p) => [p.id, p]));
  const bulk: MilkLine[] = []; const conversion: MilkLine[] = []; const receipts: ReceiptLine[] = [];
  const sachet = new Map<string, SachetLine>();
  const cancelled = new Set(moves.filter((m) => m.doc_type === 'conversion_receipt_cancel').map((m) => Number(m.doc_id)));

  for (const t of sent) {
    if (t.status === 'rejected' || t.mode === 'Own Dairy Use') continue;
    const kg = t.litres * specificGravity(t.fat_pct, t.snf_pct);
    (t.mode === 'Conversion' ? conversion : bulk).push({
      date: t.date, from: t.from, destination: t.destination, product: t.product, vehicle: t.vehicle, dc_number: t.dc_number,
      qty: r3(t.litres), unit: 'L', fat_pct: t.fat_pct, snf_pct: t.snf_pct, kg_fat: r3((kg * t.fat_pct) / 100), kg_snf: r3((kg * t.snf_pct) / 100),
    });
  }

  for (const m of moves) {
    const p = byId.get(Number(m.product_id));
    if (!p) continue;
    const unit = p.unit.toLowerCase();
    if (m.doc_type === 'conversion_receipt') {
      receipts.push({
        id: Number(m.id), date: m.entry_date, product: p.name, qty: r3(Number((unit === 'l' ? m.qty_l : unit === 'nos' ? m.qty_nos : m.qty_kg) ?? 0)), unit: p.unit,
        kg: r3(Number(m.qty_kg)), kg_fat: r3(Number(m.kg_fat)), kg_snf: r3(Number(m.kg_snf)), note: m.note ?? '', cancelled: cancelled.has(Number(m.id)),
      });
      continue;
    }
    const type = m.movement_type;
    const despatch = type === 'DISPATCH' || type === 'LOCAL_SALE' || STOCK_ENTRY_TYPES[type]?.group === 'despatch';
    if (despatch && unit === 'nos') {
      if (p.kind === 'consumable') continue; // crates and boards go out with the load but are not sold
      const key = `${m.entry_date}|${p.id}`;
      const row = sachet.get(key) ?? { date: m.entry_date, product: p.name, nos: 0, litres: 0 };
      // a cancelled load posts the reverse quantity, so it nets off
      row.nos = r3(row.nos - Number(m.qty_nos ?? 0));
      row.litres = r3(row.nos * packLitres(p.name));
      sachet.set(key, row);
      continue;
    }
    if (p.kind === 'consumable' || (!despatch && type !== 'CREAM_CONVERSION')) continue;
    const qty = -Number((unit === 'l' ? m.qty_l : m.qty_kg) ?? 0);
    const kg = -Number(m.qty_kg);
    (type === 'CREAM_CONVERSION' ? conversion : bulk).push({
      date: m.entry_date, from: 'Dairy', destination: type === 'DISPATCH' ? 'Vehicle' : STOCK_ENTRY_TYPES[type]?.label ?? type, product: p.name,
      vehicle: m.note ?? '', dc_number: '', qty: r3(qty), unit: p.unit, fat_pct: kg ? r3((-Number(m.kg_fat) / kg) * 100) : 0, snf_pct: kg ? r3((-Number(m.kg_snf) / kg) * 100) : 0,
      kg_fat: r3(-Number(m.kg_fat)), kg_snf: r3(-Number(m.kg_snf)),
    });
  }
  const byDate = <T extends { date: string }>(list: T[]) => list.sort((a, b) => a.date.localeCompare(b.date));
  return { bulk: byDate(bulk), sachet: byDate([...sachet.values()].filter((r) => r.nos !== 0)), conversion: byDate(conversion), receipts: byDate(receipts) };
}

/** Products of the "Products Stock Statement" sections, picked by code or name from the dairy's own product list. */
export const PRODUCT_SECTIONS: Record<string, (p: SectionProduct) => boolean> = {
  curd: (p) => p.kind !== 'consumable' && /curd/i.test(p.name) && !/cup/i.test(p.name),
  cup_curd: (p) => p.kind !== 'consumable' && (p.code === 'TONED_MILK' || /cup curd/i.test(p.name)),
  curd_packing: (p) => p.kind === 'consumable' && /curd|cup/i.test(p.name),
  khoa: (p) => p.kind !== 'consumable' && /kho[av]a/i.test(p.name),
  khoa_packing: (p) => p.kind === 'consumable' && /kho[av]a/i.test(p.name),
  butter: (p) => p.kind !== 'consumable' && /butter/i.test(p.name) && !/milk/i.test(p.name),
  butter_packing: (p) => p.kind === 'consumable' && /butter/i.test(p.name),
};

export async function buildSectionsWorkbook(s: Sections): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, head: string[], rows: Array<Array<string | number>>) => {
    const ws = wb.addWorksheet(name, { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.addRow(head).font = { bold: true };
    for (const r of rows) ws.addRow(r);
    ws.columns.forEach((c, n) => { c.width = n < 1 ? 12 : 16; });
  };
  const milk = ['Date', 'From', 'To', 'Product', 'Vehicle / trip', 'DC no', 'Quantity', 'Unit', 'Fat %', 'SNF %', 'Fat KG', 'SNF KG'];
  const line = (r: MilkLine) => [ddmmyyyy(r.date), r.from, r.destination, r.product, r.vehicle, r.dc_number, r.qty, r.unit, r.fat_pct, r.snf_pct, r.kg_fat, r.kg_snf];
  sheet('Bulk milk sale', milk, s.bulk.map(line));
  sheet('Sachet sale', ['Date', 'Pouch', 'Nos', 'Litres'], s.sachet.map((r) => [ddmmyyyy(r.date), r.product, r.nos, r.litres]));
  sheet('Conversion', milk, s.conversion.map(line));
  sheet('Conversion receipt', ['Date', 'Product', 'Quantity', 'Unit', 'KG', 'Fat KG', 'SNF KG', 'From / remarks'],
    s.receipts.filter((r) => !r.cancelled).map((r) => [ddmmyyyy(r.date), r.product, r.qty, r.unit, r.kg, r.kg_fat, r.kg_snf, r.note]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
