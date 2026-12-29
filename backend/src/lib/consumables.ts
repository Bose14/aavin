/** Daily consumables: what was used each day and what is left, read from the stock ledger. Pure functions. */
import ExcelJS from 'exceljs';
import { productRegister, type RegisterRaw } from './productRegister';
import { ddmmyyyy, r3 } from './common';

export interface ItemProduct { id: number; name: string; unit: string; kind: string | null }
export interface ItemLine { id: number; name: string; unit: string; opening: number; received: number; used: number; gain: number; closing: number; per_day: number }
export interface Consumables { items: ItemLine[]; days: Array<{ date: string; used: Record<string, number> }> }

/** Packing material, acids and the like, and the pouches (counted). */
export const isConsumableItem = (p: ItemProduct) => p.kind === 'consumable' || (p.kind === 'finished' && p.unit.toLowerCase() === 'nos');

export function consumables(products: ItemProduct[], rows: RegisterRaw[], from: string, to: string): Consumables {
  const items: ItemLine[] = [];
  const days = new Map<string, Record<string, number>>();
  for (const p of products.filter(isConsumableItem)) {
    const reg = productRegister(rows.filter((r) => Number(r.product_id) === p.id), p.unit, from, to, new Map());
    const t = reg.total;
    items.push({
      id: p.id, name: p.name, unit: p.unit, opening: t.opening.qty, received: t.received.qty, used: t.disposed.qty, gain: t.gain.qty, closing: t.closing.qty,
      per_day: reg.days.length ? r3(t.disposed.qty / reg.days.length) : 0,
    });
    for (const d of reg.days) {
      if (!d.disposed.qty) continue;
      days.set(d.date, { ...days.get(d.date), [p.id]: d.disposed.qty });
    }
  }
  return { items, days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, used]) => ({ date, used })) };
}

export async function buildConsumablesWorkbook(c: Consumables, from: string, to: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, head: string[], rows: Array<Array<string | number>>) => {
    const ws = wb.addWorksheet(name, { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.addRow([`Daily consumables - ${ddmmyyyy(from)} to ${ddmmyyyy(to)}`]).font = { bold: true };
    ws.addRow(head).font = { bold: true };
    for (const r of rows) ws.addRow(r);
    ws.columns.forEach((col, i) => { col.width = i ? 18 : 24; });
  };
  sheet('Stock and usage', ['Item', 'Unit', 'Opening', 'Received', 'Used', 'Gain / loss', 'Balance', 'Used per day'],
    c.items.map((i) => [i.name, i.unit, i.opening, i.received, i.used, i.gain, i.closing, i.per_day]));
  sheet('Used day wise', ['Date', ...c.items.map((i) => `${i.name} (${i.unit})`)], c.days.map((d) => [ddmmyyyy(d.date), ...c.items.map((i) => d.used[i.id] ?? '')]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
