/**
 * Disposals and returns typed on the Stock page. Each one fixes its direction and carries litres (or KG), fat and SNF,
 * so it shows on its own line of the Solid Balance report.
 */
export interface StockEntryType { label: string; direction: 'in' | 'out'; group: 'despatch' | 'other' | 'return' }

const despatch = (label: string): StockEntryType => ({ label, direction: 'out', group: 'despatch' });
const other = (label: string): StockEntryType => ({ label, direction: 'out', group: 'other' });
const back = (label: string): StockEntryType => ({ label, direction: 'in', group: 'return' });

export const STOCK_ENTRY_TYPES: Record<string, StockEntryType> = {
  DESPATCH_AMBATTUR: despatch('Ambattur'),
  DESPATCH_SNR: despatch('SNR'),
  DESPATCH_DCPP: despatch('DCPP'),
  DESPATCH_ERODE: despatch('Erode'),
  DESPATCH_CBE: despatch('Coimbatore'),
  DESPATCH_MADURAI: despatch('Madurai'),
  DESPATCH_TVM: despatch('TVM'),
  USED_ITEM: other('Used'),
  SALE_OTHER: other('Sale'),
  LOCAL_SALE: other('Local sale'),
  TO_KHOA: other('To khoa'),
  LAB_SAMPLE_OUT: other('Lab sample'),
  CREAM_CONVERSION: other('Cream conversion'),
  RETURN_SACHET_DELITE: back('Delite sachet return'),
  RETURN_SACHET_FCM: back('FCM sachet return'),
  RETURN_SACHET_STD: back('STD sachet return'),
  // milk that leaked while filling sachets and was pumped back to the silo
  RETURN_LEAKY_MILK: back('Leaky milk return (LKY)'),
  RETURN_LAB_SAMPLE: back('Lab sample return'),
  RETURN_RINSE_MILK: back('Rinse milk'),
  RETURN_BUTTER_MILK: back('Butter milk'),
  RETURN_WATER_FLUSH: back('Water flush'),
};
