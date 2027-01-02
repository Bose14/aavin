/** The solids view of the STG sheet: the same receipt and disposal lines, as fat and SNF only. Pure functions. */
import ExcelJS from 'exceljs';
import { ddmmyyyy } from './common';
import { beyondNorm, redFont } from './excelRed';
import type { StgLine, StgSection } from './stg';

export interface Solids { ltr_fat: number | null; ltr_snf: number | null; kg_fat: number; kg_snf: number }
export interface SolidLine extends Solids { label: string; kind: 'line' | 'total' | 'stock' | 'grand' | 'loss'; l: number | null; fat: number | null; snf: number | null }
export interface SolidBlock {
  key: string; title: string; receipts: SolidLine[]; disposals: SolidLine[];
  ob: Solids; received: Solids; disposed: Solids; cb: Solids; loss: Solids; loss_fat_pct: number; loss_snf_pct: number; norm_pct: number;
}

/** "Litre fat" of the dairy: litres x fat %. Powders are weighed in kg and have none. */
const litre = (l: number | null, pct: number | null) => (l && pct != null ? (l * pct) / 100 : null);
const addUp = (rows: Solids[]): Solids => {
  const sum = (k: keyof Solids) => rows.reduce((a, x) => a + (x[k] ?? 0), 0);
  const has = (k: 'ltr_fat' | 'ltr_snf') => (rows.some((x) => x[k] != null) ? sum(k) : null);
  return { ltr_fat: has('ltr_fat'), ltr_snf: has('ltr_snf'), kg_fat: sum('kg_fat'), kg_snf: sum('kg_snf') };
};
const lineOf = (x: StgLine, kind: SolidLine['kind'], label = x.label): SolidLine => ({
  label, kind, l: x.l || null, fat: x.fat, snf: x.snf, ltr_fat: litre(x.l, x.fat), ltr_snf: litre(x.l, x.snf), kg_fat: x.kg_fat ?? 0, kg_snf: x.kg_snf ?? 0,
});
/** A total of lines: litres and solids added, the % from the litre solids. */
function totalOf(label: string, rows: SolidLine[], kind: SolidLine['kind'] = 'total'): SolidLine {
  const s = addUp(rows);
  const l = rows.reduce((a, x) => a + (x.l ?? 0), 0) || null;
  return { label, kind, l, fat: l && s.ltr_fat != null ? (s.ltr_fat / l) * 100 : null, snf: l && s.ltr_snf != null ? (s.ltr_snf / l) * 100 : null, ...s };
}

const NOT_LINES = new Set(['Total', 'OB', 'CB', 'Grand Total', 'Loss/Gain', 'Loss/Gain %', 'CMPDD Norms %']);

export function solidStg(sections: StgSection[]): SolidBlock[] {
  return sections.map((s) => {
    const used = (rows: StgLine[]) => rows.filter((x) => !NOT_LINES.has(x.label) && !!(x.l || x.kg || x.kg_fat || x.kg_snf)).map((x) => lineOf(x, 'line'));
    const stock = (rows: StgLine[], label: string, name: string) => {
      const x = rows.find((r) => r.label === label);
      return x && (x.l || x.kg || x.kg_fat || x.kg_snf) ? [lineOf(x, 'stock', name)] : [];
    };
    const inLines = used(s.receipts), outLines = used(s.disposals);
    const opening = stock(s.receipts, 'OB', 'Opening balance'), closing = stock(s.disposals, 'CB', 'Closing balance');
    const received = totalOf('Total receipt', inLines), disposed = totalOf('Total disposal', outLines);
    const inAll = totalOf('Receipt + opening', [...inLines, ...opening], 'grand'), outAll = totalOf('Disposal + closing', [...outLines, ...closing], 'grand');
    // loss or gain as on the sheet: its own kg figures, so both tabs show the same
    const sheet = s.disposals.find((x) => x.label === 'Loss/Gain');
    // there is no litre fat of loss: powders bring kg solids without litres, so the litre sides do not compare
    const loss: Solids = { ltr_fat: null, ltr_snf: null, kg_fat: sheet?.kg_fat ?? outAll.kg_fat - inAll.kg_fat, kg_snf: sheet?.kg_snf ?? outAll.kg_snf - inAll.kg_snf };
    const pct = s.disposals.find((x) => x.label === 'Loss/Gain %');
    return {
      key: s.key, title: s.title,
      receipts: [...inLines, received, ...opening, inAll],
      disposals: [...outLines, disposed, ...closing, outAll, { label: 'Loss / gain', kind: 'loss' as const, l: null, fat: null, snf: null, ...loss }],
      ob: addUp(opening), received: addUp(inLines), disposed: addUp(outLines), cb: addUp(closing), loss,
      loss_fat_pct: pct?.kg_fat ?? 0, loss_snf_pct: pct?.kg_snf ?? 0,
      norm_pct: s.disposals.find((x) => x.label === 'CMPDD Norms %')?.kg_fat ?? 0,
    };
  });
}

const HEADS = ['Lit', 'Fat %', 'SNF %', 'Ltr Fat', 'Ltr SNF', 'Kg Fat', 'Kg SNF'];
const KEYS = ['l', 'fat', 'snf', 'ltr_fat', 'ltr_snf', 'kg_fat', 'kg_snf'] as const;
const FORMATS = ['0', '0.00', '0.00', '0.000', '0.000', '0.000', '0.000'];

export async function buildSolidStgWorkbook(blocks: SolidBlock[], date: string, unionName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Solids STG', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const thin = { style: 'thin' as const };
  const title = (text: string) => {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, 8);
    row.font = { bold: true, size: 12 };
    row.alignment = { horizontal: 'center' };
  };
  title(unionName);
  title(`SOLIDS STG - ${ddmmyyyy(date)}`);
  for (const b of blocks) {
    ws.addRow([]);
    title(b.title);
    for (const [side, rows] of [['Receipt', b.receipts], ['Disposal', b.disposals]] as const) {
      const head = ws.addRow([side, ...HEADS]);
      head.font = { bold: true };
      const added = [head];
      for (const x of rows) {
        const row = ws.addRow([x.label, ...KEYS.map((k) => x[k])]);
        FORMATS.forEach((f, c) => { row.getCell(2 + c).numFmt = f; });
        if (x.kind !== 'line') row.font = { bold: true };
        if (x.kind === 'loss') {
          if (beyondNorm(b.loss_fat_pct, 100, b.norm_pct)) redFont(row.getCell(2 + KEYS.indexOf('kg_fat')));
          if (beyondNorm(b.loss_snf_pct, 100, b.norm_pct)) redFont(row.getCell(2 + KEYS.indexOf('kg_snf')));
        }
        added.push(row);
      }
      for (const row of added) for (let c = 1; c <= 8; c += 1) row.getCell(c).border = { top: thin, bottom: thin, left: thin, right: thin };
    }
  }
  [34, 11, 9, 9, 11, 11, 11, 11].forEach((w, c) => { ws.getColumn(c + 1).width = w; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
