/**
 * Plant capacity use and the accounts of stock held for other unions, with their audit workbook. Pure functions.
 */
import ExcelJS from 'exceljs';
import { r3 } from './common';

/** Movements that bring a product into being: what counts as the plant's throughput against its capacity. */
export const THROUGHPUT_TYPES = ['BMC_RECEIPT', 'PRODUCTION_OUTPUT', 'SEPARATION_OUTPUT', 'CONVERSION_IN', 'PACKING_OUTPUT'];

export interface CapacityRow { month: string; product: string; unit: string; per_day: number; days: number; capacity: number; actual: number; used_pct: number }

/** Month by month: what was received or made against capacity per day times the days of the month within the period. */
export function capacityUse(
  capacities: Array<{ product_id: number; name: string; unit: string; per_day: number }>,
  moves: Array<{ product_id: number; entry_date: string; movement_type: string; qty_kg: number; qty_l: number | null; qty_nos: number | null }>,
  from: string, to: string,
): CapacityRow[] {
  const months: Array<{ month: string; days: number }> = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) {
    const month = new Date(t).toISOString().slice(0, 7);
    if (months[months.length - 1]?.month === month) months[months.length - 1].days += 1;
    else months.push({ month, days: 1 });
  }
  return months.flatMap(({ month, days }) => capacities.map((c) => {
    const u = c.unit.toLowerCase();
    const actual = r3(moves.filter((m) => Number(m.product_id) === c.product_id && m.entry_date.slice(0, 7) === month && m.entry_date >= from && m.entry_date <= to && THROUGHPUT_TYPES.includes(m.movement_type))
      .reduce((a, m) => a + Number((u === 'l' ? m.qty_l : u === 'nos' ? m.qty_nos : m.qty_kg) ?? 0), 0));
    const capacity = r3(c.per_day * days);
    return { month, product: c.name, unit: c.unit, per_day: c.per_day, days, capacity, actual, used_pct: capacity > 0 ? r3((actual / capacity) * 100) : 0 };
  }));
}

export interface PartyEntry { entry_date: string; party: string; product_id: number; entry_type: string; qty: number; fat_pct: number; snf_pct: number; cancelled: boolean }
export interface PartyRow {
  party: string; product: string; unit: string; opening: number; received: number; disposed: number; closing: number; closing_fat_kg: number; closing_snf_kg: number;
}

/**
 * Stock held for another union or federation: a separate account per party and product. It does not change the dairy's
 * own stock. Fat and SNF are worked on the quantity as typed (KG for butter, ghee and powder).
 */
export function partyAccounts(entries: PartyEntry[], products: Array<{ id: number; name: string; unit: string }>, from: string, to: string): PartyRow[] {
  const by = new Map<string, PartyRow>();
  for (const e of entries) {
    if (e.cancelled || e.entry_date > to) continue;
    const p = products.find((x) => x.id === Number(e.product_id));
    const key = `${e.party.trim().toLowerCase()}|${e.product_id}`;
    const row = by.get(key) ?? { party: e.party.trim(), product: p?.name ?? '', unit: p?.unit ?? '', opening: 0, received: 0, disposed: 0, closing: 0, closing_fat_kg: 0, closing_snf_kg: 0 };
    const qty = Number(e.qty);
    const sign = e.entry_type === 'disposal' ? -1 : 1;
    if (e.entry_type === 'opening' || e.entry_date < from) row.opening = r3(row.opening + sign * qty);
    else if (e.entry_type === 'receipt') row.received = r3(row.received + qty);
    else row.disposed = r3(row.disposed + qty);
    row.closing = r3(row.opening + row.received - row.disposed);
    row.closing_fat_kg = r3(row.closing_fat_kg + (sign * qty * Number(e.fat_pct)) / 100);
    row.closing_snf_kg = r3(row.closing_snf_kg + (sign * qty * Number(e.snf_pct)) / 100);
    by.set(key, row);
  }
  return [...by.values()].sort((a, b) => a.party.localeCompare(b.party) || a.product.localeCompare(b.product));
}

export async function buildCapacityWorkbook(a: { capacity: CapacityRow[]; parties: PartyRow[] }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, head: string[], rows: Array<Array<string | number | null>>) => {
    const ws = wb.addWorksheet(name, { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.addRow(head).font = { bold: true };
    for (const r of rows) ws.addRow(r);
    ws.columns.forEach((c, n) => { c.width = n < 2 ? 22 : 13; });
  };
  sheet('Capacity', ['Month', 'Product', 'Unit', 'Per day', 'Days', 'Capacity', 'Actual', 'Used %'],
    a.capacity.map((r) => [r.month, r.product, r.unit, r.per_day, r.days, r.capacity, r.actual, r.used_pct]));
  sheet('Other unions', ['Union / party', 'Product', 'Unit', 'Opening', 'Received', 'Disposed', 'Closing', 'Fat (kg)', 'SNF (kg)'],
    a.parties.map((r) => [r.party, r.product, r.unit, r.opening, r.received, r.disposed, r.closing, r.closing_fat_kg, r.closing_snf_kg]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
