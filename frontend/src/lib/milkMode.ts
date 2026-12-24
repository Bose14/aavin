/** Why the milk leaves, as chosen on both despatch forms. */
export const MILK_MODES = [
  { value: 'sales', label: 'Sales' },
  { value: 'conversion', label: 'Conversion' },
  { value: 'own_use', label: 'Own Dairy Use' },
];
export const milkModeLabel = (v: string | null | undefined) => MILK_MODES.find((m) => m.value === v)?.label ?? '—';
