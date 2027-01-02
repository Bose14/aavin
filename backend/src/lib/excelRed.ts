import type ExcelJS from 'exceljs';

/** A loss or shortage figure in a downloaded sheet is printed in red. Call after the cell has its font. */
export const redFont = (cell: ExcelJS.Cell) => { cell.font = { ...cell.font, color: { argb: 'FFC00000' } }; };

/** True when a loss is more than the norm: `loss` as a percentage of `base`, read to two decimals, is below -`normPct`. Give base 100 for a figure that already is a percentage. */
export const beyondNorm = (loss: unknown, base: unknown, normPct: number) =>
  typeof loss === 'number' && typeof base === 'number' && base > 0 && Math.round((loss / base) * 10000) / 100 < -normPct;
