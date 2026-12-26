import { supabase } from '../supabase';
import { MfgError, audit } from './mfgStore';
import { num } from './common';
import { NORMS, DEFAULT_NORMS, type NormKey, type Norms } from './normDefs';

export { NORMS, DEFAULT_NORMS };
export type { NormKey, Norms, StgNorms } from './normDefs';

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
