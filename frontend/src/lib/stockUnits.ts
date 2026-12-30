/**
 * How a stock entry is typed, decided by the product (not by its name): counted items in Nos, weighed consumables
 * (film, boards by weight) in KG only, and milk products in Lit or KG with fat and SNF.
 */
export type StockUom = 'L' | 'kg' | 'nos';

export interface StockProduct { unit: string; kind: string | null }
export interface StockInputMode { uoms: StockUom[]; defaultUom: StockUom; fatSnf: boolean }

export function stockInputMode(p: StockProduct | undefined): StockInputMode {
  if (!p) return { uoms: ['L', 'kg'], defaultUom: 'L', fatSnf: true };
  const unit = p.unit.toLowerCase();
  if (unit === 'nos') return { uoms: ['nos'], defaultUom: 'nos', fatSnf: false };
  if (p.kind === 'consumable') return { uoms: ['kg'], defaultUom: 'kg', fatSnf: false };
  if (unit === 'kg') return { uoms: ['kg', 'L'], defaultUom: 'kg', fatSnf: true };
  return { uoms: ['L', 'kg'], defaultUom: 'L', fatSnf: true };
}

export const UOM_LABEL: Record<StockUom, string> = { L: 'Lit', kg: 'KG', nos: 'Nos' };

/** Film is weighed: the number of films in a weight, from the grams of one film (null when that is not known). */
export const filmCount = (kg: number, gramsEach: number | null | undefined): number | null => (gramsEach && gramsEach > 0 && kg > 0 ? Math.floor((kg * 1000) / gramsEach + 1e-6) : null);

/** Packed curd comes into stock from the Curd Sachets page, so it is not offered for Opening, Receipt or Adjustment (despatch and returns still are). */
export const offeredForEntry = (code: string, entry: string): boolean => !(code.startsWith('CURD_SACHET_') && ['OPENING', 'RECEIPT', 'PHYSICAL_ADJUSTMENT'].includes(entry));
