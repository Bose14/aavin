/** The daily registers: consumables used, curd crates with the vehicle penalty. Records only, no stock movement. */
import ExcelJS from 'exceljs';
import { ddmmyyyy, r3 } from './common';

interface Field { key: string; label: string; type: 'text' | 'number'; required?: boolean; total?: boolean }
export interface RegisterDef { title: string; name: string; fields: Field[] }

export const REGISTERS = {
  consumables: {
    title: 'Daily Consumables', name: 'Item', fields: [
      { key: 'unit', label: 'Unit', type: 'text', required: true },
      { key: 'qty', label: 'Used today', type: 'number', required: true, total: true },
      { key: 'remarks', label: 'Remarks', type: 'text' },
    ],
  },
  crates: {
    title: 'Curd Crate Account and Vehicle Penalty', name: 'Vehicle number', fields: [
      { key: 'route', label: 'Route', type: 'text' },
      { key: 'sent', label: 'Crates sent', type: 'number', required: true, total: true },
      { key: 'returned', label: 'Crates returned', type: 'number', required: true, total: true },
      { key: 'penalty', label: 'Penalty (Rs)', type: 'number', total: true },
      { key: 'remarks', label: 'Reason / remarks', type: 'text' },
    ],
  },
} satisfies Record<string, RegisterDef>;
export type RegisterKey = keyof typeof REGISTERS;
export const isRegister = (k: string): k is RegisterKey => Object.prototype.hasOwnProperty.call(REGISTERS, k);

export interface RegisterRow { name: string; data: Record<string, string | number> }

/** Typed rows, checked. A row with no name is skipped. */
export function readRows(kind: RegisterKey, rows: unknown[]): { errors: string[]; rows: RegisterRow[] } {
  const def: RegisterDef = REGISTERS[kind];
  const errors: string[] = [];
  const out: RegisterRow[] = [];
  const seen = new Set<string>();
  rows.forEach((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const name = String(r.name ?? '').trim().slice(0, 80);
    if (!name) return;
    const where = `Line ${i + 1} (${name})`;
    if (kind !== 'crates') {
      if (seen.has(name.toLowerCase())) { errors.push(`${where}: entered twice.`); return; }
      seen.add(name.toLowerCase());
    }
    const data: Record<string, string | number> = {};
    for (const f of def.fields) {
      const v = String(r[f.key] ?? '').trim();
      if (!v) { if (f.required) errors.push(`${where}: enter ${f.label.toLowerCase()}.`); continue; }
      if (f.type === 'number') {
        const n = Number(v);
        if (!(n >= 0 && n < 1e9)) errors.push(`${where}: ${f.label} must be a number, 0 or more.`);
        else data[f.key] = r3(n);
      } else data[f.key] = v.slice(0, 200);
    }
    out.push({ name, data });
  });
  if (!out.length && !errors.length) errors.push('Nothing to save.');
  return { errors, rows: out };
}

export interface Saved { entry_date: string; name: string; data: Record<string, string | number>; cancelled: boolean }
export type SummaryRow = Record<string, string | number>;

/** Per item or vehicle for the period. Cancelled lines are left out. */
export function summarise(kind: RegisterKey, entries: Saved[]): SummaryRow[] {
  const by = new Map<string, SummaryRow>();
  for (const e of entries) {
    if (e.cancelled) continue;
    const unit = kind === 'consumables' ? String(e.data.unit ?? '') : '';
    const key = `${e.name.toLowerCase()}|${unit.toLowerCase()}`;
    const row: SummaryRow = by.get(key) ?? { name: e.name, days: 0, ...(unit ? { unit } : {}) };
    row.days = Number(row.days) + 1;
    const add = (k: string, v: number) => { row[k] = r3(Number(row[k] ?? 0) + v); };
    if (kind === 'consumables') add('qty', Number(e.data.qty ?? 0));
    if (kind === 'crates') {
      for (const k of ['sent', 'returned', 'penalty']) add(k, Number(e.data[k] ?? 0));
      row.pending = r3(Number(row.sent) - Number(row.returned));
    }
    by.set(key, row);
  }
  return [...by.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export function summaryColumns(kind: RegisterKey): Array<[string, string]> {
  const name: [string, string] = ['name', REGISTERS[kind].name];
  if (kind === 'consumables') return [name, ['unit', 'Unit'], ['days', 'Days'], ['qty', 'Total used']];
  return [name, ['days', 'Entries'], ['sent', 'Crates sent'], ['returned', 'Crates returned'], ['pending', 'Not returned'], ['penalty', 'Penalty (Rs)']];
}

export async function buildRegisterWorkbook(kind: RegisterKey, entries: Saved[]): Promise<Buffer> {
  const def: RegisterDef = REGISTERS[kind];
  const wb = new ExcelJS.Workbook();
  const sheet = (title: string, head: string[], rows: Array<Array<string | number>>) => {
    const ws = wb.addWorksheet(title, { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.addRow(head).font = { bold: true };
    for (const r of rows) ws.addRow(r);
    ws.columns.forEach((c, n) => { c.width = n < 2 ? 22 : 16; });
  };
  const columns = summaryColumns(kind);
  sheet('Summary', columns.map(([, label]) => label), summarise(kind, entries).map((r) => columns.map(([k]) => r[k] ?? '')));
  sheet('Day wise', ['Date', def.name, ...def.fields.map((f) => f.label)],
    entries.filter((e) => !e.cancelled).map((e) => [ddmmyyyy(e.entry_date), e.name, ...def.fields.map((f) => e.data[f.key] ?? '')]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
