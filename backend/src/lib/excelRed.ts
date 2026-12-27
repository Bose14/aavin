import type ExcelJS from 'exceljs';

/** A loss or shortage figure in a downloaded sheet is printed in red. Call after the cell has its font. */
export const redFont = (cell: ExcelJS.Cell) => { cell.font = { ...cell.font, color: { argb: 'FFC00000' } }; };

/** True for a figure that reads as below zero once rounded to the sheet's three decimals. */
export const isShort = (v: unknown) => typeof v === 'number' && v < -0.0005;
