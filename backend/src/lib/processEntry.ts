/**
 * A process entry: what one process took and what it gave (churning, ghee, powder, khoa, paneer, ice cream, filling tins).
 * One form for every process, so a dairy adds a process by name instead of needing a new screen. Pure functions; the
 * store reads products and posts the result.
 */
import ExcelJS from 'exceljs';
import { specificGravity } from './prepChart';
import { r3 } from './common';

export interface ProcessProduct { id: number; name: string; unit: string; kind: string; code?: string | null }
/** Made on the Preparation and Separation screens: entering them here as well would count them twice. */
export const OWN_SCREEN = ['WHOLE_MILK', 'MILK_2', 'MILK_3', 'DELITE', 'FCM', 'STD', 'CREAM', 'SACHET_CURD', 'TONED_MILK'];
export interface ProcessLineInput { product_id?: unknown; qty?: unknown; fat_pct?: unknown; snf_pct?: unknown }
export interface ProcessLine { side: 'in' | 'out'; product_id: number; name: string; unit: string; qty: number; fat_pct: number; snf_pct: number; kg: number; kg_fat: number; kg_snf: number }
export interface ProcessLedgerRow { product_id: number; movement_type: string; qty_kg: number; kg_fat: number; kg_snf: number; qty_l: number | null; qty_nos: number; note: string }
export interface ProcessResult {
  errors: string[]; lines: ProcessLine[]; ledger: ProcessLedgerRow[]; is_packing: boolean;
  in_kg_fat: number; in_kg_snf: number; out_kg_fat: number; out_kg_snf: number;
}

const blank = (v: unknown) => v == null || String(v).trim() === '';

export function buildProcess(processName: string, products: ProcessProduct[], inputs: ProcessLineInput[], outputs: ProcessLineInput[]): ProcessResult {
  const errors: string[] = [];
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines: ProcessLine[] = [];
  const seen = new Set<string>();
  const read = (side: 'in' | 'out', list: ProcessLineInput[]) => {
    list.forEach((raw, i) => {
      const where = `${side === 'in' ? 'Input' : 'Output'} ${i + 1}`;
      const p = byId.get(Number(raw.product_id));
      if (!p) { errors.push(`${where}: choose the product.`); return; }
      const unit = p.unit.toLowerCase();
      const qty = Number(raw.qty);
      if (blank(raw.qty) || !(qty > 0)) { errors.push(`${where} (${p.name}): enter the quantity.`); return; }
      if (unit === 'nos' && !Number.isInteger(qty)) { errors.push(`${where} (${p.name}): enter a whole number.`); return; }
      // counted packs and consumables carry no fat or SNF
      const solids = unit !== 'nos' && p.kind !== 'consumable';
      if (solids && (blank(raw.fat_pct) || blank(raw.snf_pct))) { errors.push(`${where} (${p.name}): enter fat % and SNF % (0 if none).`); return; }
      const fat = solids ? Number(raw.fat_pct) : 0;
      const snf = solids ? Number(raw.snf_pct) : 0;
      if (!(fat >= 0 && fat <= 100 && snf >= 0 && snf <= 100 && fat + snf <= 100.0001)) { errors.push(`${where} (${p.name}): fat and SNF must be between 0 and 100 together.`); return; }
      if (side === 'out' && OWN_SCREEN.includes(p.code ?? '')) { errors.push(`${p.name} is made on its own screen (Preparation / Separation). Enter it there.`); return; }
      if (seen.has(`${p.id}`)) { errors.push(`${p.name} is entered twice.`); return; }
      seen.add(`${p.id}`);
      const kg = unit === 'nos' ? 0 : unit === 'l' ? qty * (fat || snf ? specificGravity(fat, snf) : 1) : qty;
      lines.push({ side, product_id: p.id, name: p.name, unit: p.unit, qty, fat_pct: fat, snf_pct: snf, kg: r3(kg), kg_fat: r3((kg * fat) / 100), kg_snf: r3((kg * snf) / 100) });
    });
  };
  if (!inputs.length) errors.push('Add what was used.');
  if (!outputs.length) errors.push('Add what was got.');
  read('in', inputs);
  read('out', outputs);

  const made = lines.filter((l) => l.side === 'out');
  const counted = made.filter((l) => l.unit.toLowerCase() === 'nos');
  const is_packing = counted.length > 0;
  if (is_packing && counted.length !== made.length) errors.push('Enter packs (Nos) and bulk products in separate entries.');

  const kind = (id: number) => byId.get(id)!.kind;
  const ledger = lines.map((l): ProcessLedgerRow => {
    const sign = l.side === 'in' ? -1 : 1;
    const unit = l.unit.toLowerCase();
    const type = l.side === 'in'
      ? (kind(l.product_id) === 'consumable' ? 'CONSUMABLE_USED' : is_packing ? 'PACKING_MILK_OUT' : 'CONVERSION_OUT')
      : (is_packing ? 'PACKING_OUTPUT' : 'CONVERSION_IN');
    return {
      product_id: l.product_id, movement_type: type, qty_kg: sign * l.kg, kg_fat: sign * l.kg_fat, kg_snf: sign * l.kg_snf,
      qty_l: unit === 'l' ? sign * l.qty : null, qty_nos: unit === 'nos' ? sign * l.qty : 0, note: processName,
    };
  });
  const sum = (side: 'in' | 'out', k: 'kg_fat' | 'kg_snf') => r3(lines.filter((l) => l.side === side).reduce((a, l) => a + l[k], 0));
  return { errors, lines, ledger, is_packing, in_kg_fat: sum('in', 'kg_fat'), in_kg_snf: sum('in', 'kg_snf'), out_kg_fat: sum('out', 'kg_fat'), out_kg_snf: sum('out', 'kg_snf') };
}

export interface ConversionSum { entry_date: string; process_id: number; status: string; is_packing: boolean; in_kg_fat: number; in_kg_snf: number; out_kg_fat: number; out_kg_snf: number }
export interface ProcessType { id: number; name: string; norm_fat_loss_pct: number | null; norm_snf_loss_pct: number | null }
export interface LossRow {
  month: string; process: string; in_fat: number; out_fat: number; loss_fat: number; loss_fat_pct: number; norm_fat: number | null;
  in_snf: number; out_snf: number; loss_snf: number; loss_snf_pct: number; norm_snf: number | null;
}

/** Fat and SNF lost per month and process, beside the dairy's own norm. Filling packs and cancelled entries are left out. */
export function processLoss(entries: ConversionSum[], types: ProcessType[]): LossRow[] {
  const by = new Map<string, ConversionSum[]>();
  for (const e of entries) {
    if (e.status !== 'posted' || e.is_packing) continue;
    const key = `${e.entry_date.slice(0, 7)}|${e.process_id}`;
    by.set(key, [...(by.get(key) ?? []), e]);
  }
  const rows = [...by.entries()].map(([key, list]) => {
    const [month, id] = key.split('|');
    const t = types.find((x) => x.id === Number(id));
    const sum = (k: 'in_kg_fat' | 'in_kg_snf' | 'out_kg_fat' | 'out_kg_snf') => r3(list.reduce((a, e) => a + Number(e[k]), 0));
    const [in_fat, out_fat, in_snf, out_snf] = [sum('in_kg_fat'), sum('out_kg_fat'), sum('in_kg_snf'), sum('out_kg_snf')];
    const pct = (loss: number, of: number) => (of > 0 ? r3((loss / of) * 100) : 0);
    return {
      month, process: t?.name ?? '', in_fat, out_fat, loss_fat: r3(in_fat - out_fat), loss_fat_pct: pct(in_fat - out_fat, in_fat), norm_fat: t?.norm_fat_loss_pct ?? null,
      in_snf, out_snf, loss_snf: r3(in_snf - out_snf), loss_snf_pct: pct(in_snf - out_snf, in_snf), norm_snf: t?.norm_snf_loss_pct ?? null,
    };
  });
  return rows.sort((a, b) => a.month.localeCompare(b.month) || a.process.localeCompare(b.process));
}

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

export async function buildProcessWorkbook(a: { loss: LossRow[]; capacity: CapacityRow[]; parties: PartyRow[] }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, head: string[], rows: Array<Array<string | number | null>>) => {
    const ws = wb.addWorksheet(name, { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.addRow(head).font = { bold: true };
    for (const r of rows) ws.addRow(r);
    ws.columns.forEach((c, n) => { c.width = n < 2 ? 22 : 13; });
  };
  sheet('Process loss', ['Month', 'Process', 'Fat in (kg)', 'Fat out (kg)', 'Fat loss (kg)', 'Fat loss %', 'Norm %', 'SNF in (kg)', 'SNF out (kg)', 'SNF loss (kg)', 'SNF loss %', 'Norm %'],
    a.loss.map((r) => [r.month, r.process, r.in_fat, r.out_fat, r.loss_fat, r.loss_fat_pct, r.norm_fat, r.in_snf, r.out_snf, r.loss_snf, r.loss_snf_pct, r.norm_snf]));
  sheet('Capacity', ['Month', 'Product', 'Unit', 'Per day', 'Days', 'Capacity', 'Actual', 'Used %'],
    a.capacity.map((r) => [r.month, r.product, r.unit, r.per_day, r.days, r.capacity, r.actual, r.used_pct]));
  sheet('Other unions', ['Union / party', 'Product', 'Unit', 'Opening', 'Received', 'Disposed', 'Closing', 'Fat (kg)', 'SNF (kg)'],
    a.parties.map((r) => [r.party, r.product, r.unit, r.opening, r.received, r.disposed, r.closing, r.closing_fat_kg, r.closing_snf_kg]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
