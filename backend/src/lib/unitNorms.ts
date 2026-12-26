import { supabase } from '../supabase';
import { MfgError, audit } from './mfgStore';
import { num } from './common';

/**
 * Norms: the numbers a dairy unit may set for itself (Unit Setup). Each has a standard value used until the unit changes it
 * (stored in `mfg_unit_norms`; no row = standard). A new norm is added here only: the Unit Setup screen is built from this list.
 */
export const NORMS = [
  { key: 'vehicle_tray_litres', group: 'Marketing vehicles', label: 'Milk in one tray', unit: 'L', def: 12, min: 1, max: 100 },
  { key: 'vehicle_tray_kg', group: 'Marketing vehicles', label: 'Full tray weight (milk + tray)', unit: 'kg', def: 13.872, min: 1, max: 200 },
  { key: 'vehicle_crate_kg', group: 'Marketing vehicles', label: 'Empty tray weight (report CRT.WT)', unit: 'kg', def: 1.5, min: 0, max: 50 },
  { key: 'vehicle_gross_tolerance_kg', group: 'Marketing vehicles', label: 'Gross weight difference allowed (green up to)', unit: 'kg', def: 10, min: 0, max: 1000 },
  { key: 'vehicle_day_shift_end_hour', group: 'Marketing vehicles', label: 'Day shift ends at (hour, 24-hour clock)', unit: 'hour', def: 12, min: 1, max: 23 },
] as const;
export type NormKey = (typeof NORMS)[number]['key'];
export type Norms = Record<NormKey, number>;

export const DEFAULT_NORMS = Object.fromEntries(NORMS.map((n) => [n.key, n.def])) as Norms;

/** The unit's norms: its own value where it set one, the standard value otherwise. */
export async function getNorms(unit: string): Promise<Norms> {
  const { data, error } = await supabase.from('mfg_unit_norms').select('norm_key, value').eq('dairy_unit_id', unit);
  if (error) throw new Error(error.message);
  const out: Norms = { ...DEFAULT_NORMS };
  for (const r of data ?? []) { const k = String(r.norm_key) as NormKey; if (k in out) out[k] = num(r.value); }
  return out;
}

export async function listNormConfig(unit: string) {
  const cur = await getNorms(unit);
  return NORMS.map((n) => ({ key: n.key, group: n.group, label: n.label, unit: n.unit, standard: n.def, min: n.min, max: n.max, value: cur[n.key], changed: cur[n.key] !== n.def }));
}

/** Sets a norm for the unit; `null` goes back to the standard value. */
export async function setNorm(unit: string, userId: string, userName: string, key: string, value: unknown) {
  const def = NORMS.find((n) => n.key === key);
  if (!def) throw new MfgError('Unknown norm', 404);
  if (value === null) {
    const { error } = await supabase.from('mfg_unit_norms').delete().eq('dairy_unit_id', unit).eq('norm_key', key);
    if (error) throw new Error(error.message);
    await audit(unit, 'unit_setup', 0, 'norm_reset', null, String(def.def), userId, userName, { norm: key });
    return { key, value: def.def };
  }
  const v = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  if (!Number.isFinite(v) || String(value ?? '').trim() === '') throw new MfgError(`Enter a number for ${def.label}.`);
  if (v < def.min || v > def.max) throw new MfgError(`${def.label} must be between ${def.min} and ${def.max} ${def.unit}.`);
  if (key === 'vehicle_day_shift_end_hour' && !Number.isInteger(v)) throw new MfgError('The shift end is a whole hour.');
  const { error } = await supabase.from('mfg_unit_norms').upsert({ dairy_unit_id: unit, norm_key: key, value: v, updated_by: userName, updated_at: new Date().toISOString() }, { onConflict: 'dairy_unit_id,norm_key' });
  if (error) throw new Error(error.message);
  await audit(unit, 'unit_setup', 0, 'norm_set', null, String(v), userId, userName, { norm: key });
  return { key, value: v };
}
