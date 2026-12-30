/** The list of norms with their standard values (pure: no database), used by the report builders and by unitNorms.ts. */
/**
 * Norms: the numbers a dairy unit may set for itself (Unit Setup). Each has a standard value used until the unit changes it
 * (stored in `mfg_unit_norms`; no row = standard). A new norm is added here only: the Unit Setup screen is built from this list.
 */
export const NORMS = [
  { key: 'vehicle_tray_litres', group: 'Marketing vehicles', label: 'Milk in one tray', unit: 'L', def: 12, min: 1, max: 100 },
  { key: 'vehicle_packs_milk', group: 'Marketing vehicles', label: 'Milk for packing is taken from the vehicle loading (1 = yes: trays loaded x pouches per tray; 0 = not taken from the loading)', unit: '0/1', def: 0, min: 0, max: 1 },
  { key: 'vehicle_tray_kg', group: 'Marketing vehicles', label: 'Full tray weight (milk + tray)', unit: 'kg', def: 13.872, min: 1, max: 200 },
  { key: 'vehicle_crate_kg', group: 'Marketing vehicles', label: 'Empty tray weight (report CRT.WT)', unit: 'kg', def: 1.5, min: 0, max: 50 },
  { key: 'vehicle_gross_tolerance_kg', group: 'Marketing vehicles', label: 'Gross weight difference allowed (green up to)', unit: 'kg', def: 10, min: 0, max: 1000 },
  { key: 'vehicle_day_shift_end_hour', group: 'Marketing vehicles', label: 'Day shift ends at (hour, 24-hour clock)', unit: 'hour', def: 12, min: 1, max: 23 },
  { key: 'vehicle_crate_penalty_rs', group: 'Marketing vehicles', label: 'Penalty for one crate not returned', unit: 'Rs', def: 0, min: 0, max: 10000 },
  { key: 'process_loss_tolerance_pct', group: 'Process charts', label: 'Loss allowed between what is used and what is obtained (% of the fat / SNF used) before the chart says Adjust', unit: '%', def: 1, min: 0, max: 100 },
  { key: 'curd_sg', group: 'Curd sachets', label: 'Specific gravity of curd milk (fat 1.5 / SNF 11.5 gives 1.0434)', unit: 'kg/L', def: 1.043, min: 1, max: 1.2 },
  { key: 'curd_process_loss_pct', group: 'Curd sachets', label: 'Process loss allowed when the milk is worked back from the sachets', unit: '%', def: 2, min: 0, max: 50 },
  { key: 'curd_film_g_100', group: 'Curd sachets', label: 'Standard film for one 100 g sachet', unit: 'g', def: 1.16, min: 0, max: 100 },
  { key: 'curd_film_g_120', group: 'Curd sachets', label: 'Standard film for one 120 g sachet', unit: 'g', def: 1.226, min: 0, max: 100 },
  { key: 'curd_film_g_500', group: 'Curd sachets', label: 'Standard film for one 500 g sachet', unit: 'g', def: 2.38, min: 0, max: 100 },
  { key: 'stg_bmc_density', group: 'STG / TS report', label: "BMC milk density used for the BMC's fat and SNF %", unit: 'kg/L', def: 1.0275, min: 1, max: 1.1 },
  { key: 'stg_sep_adj_fat_kg', group: 'STG / TS report', label: 'Separation: fat added to the whole milk used', unit: 'kg', def: 8.5, min: 0, max: 1000 },
  { key: 'stg_sep_adj_snf_kg', group: 'STG / TS report', label: 'Separation: SNF added to the whole milk used', unit: 'kg', def: 3, min: 0, max: 1000 },
  { key: 'stg_delite_fat', group: 'STG / TS report', label: 'Delite milk standard fat', unit: '%', def: 3.5, min: 0, max: 100 },
  { key: 'stg_delite_snf', group: 'STG / TS report', label: 'Delite milk standard SNF', unit: '%', def: 8.5, min: 0, max: 100 },
  { key: 'stg_delite_adjust_kg', group: 'STG / TS report', label: 'Delite total: kg added', unit: 'kg', def: 1, min: 0, max: 1000 },
  { key: 'stg_fcm_fat', group: 'STG / TS report', label: 'FCM standard fat', unit: '%', def: 6, min: 0, max: 100 },
  { key: 'stg_fcm_snf', group: 'STG / TS report', label: 'FCM standard SNF', unit: '%', def: 9, min: 0, max: 100 },
  { key: 'stg_std_fat', group: 'STG / TS report', label: 'STD standard fat', unit: '%', def: 4.5, min: 0, max: 100 },
  { key: 'stg_std_snf', group: 'STG / TS report', label: 'STD standard SNF', unit: '%', def: 8.5, min: 0, max: 100 },
  { key: 'stg_curd_fat', group: 'STG / TS report', label: 'Curd milk fat', unit: '%', def: 1.5, min: 0, max: 100 },
  { key: 'stg_curd_snf', group: 'STG / TS report', label: 'Curd milk SNF', unit: '%', def: 11.5, min: 0, max: 100 },
  { key: 'stg_smp_fat', group: 'STG / TS report', label: 'SMP fat', unit: '%', def: 0.65, min: 0, max: 100 },
  { key: 'stg_smp_snf', group: 'STG / TS report', label: 'SMP SNF', unit: '%', def: 96.15, min: 0, max: 100 },
] as const;
export type NormKey = (typeof NORMS)[number]['key'];
export type Norms = Record<NormKey, number>;
/** The norms the STG sheet (and the TS sheet made from it) uses. */
export type StgNorms = Pick<Norms, 'stg_bmc_density' | 'stg_sep_adj_fat_kg' | 'stg_sep_adj_snf_kg' | 'stg_delite_fat' | 'stg_delite_snf' | 'stg_delite_adjust_kg' | 'stg_fcm_fat' | 'stg_fcm_snf' | 'stg_std_fat' | 'stg_std_snf' | 'stg_curd_fat' | 'stg_curd_snf' | 'stg_smp_fat' | 'stg_smp_snf'>;

export const DEFAULT_NORMS = Object.fromEntries(NORMS.map((n) => [n.key, n.def])) as Norms;

