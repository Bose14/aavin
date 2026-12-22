import { supabase } from '../supabase';
import { MfgError } from './mfgStore';

export interface ScaleSettingsRow {
  enabled: boolean; baud_rate: number; data_bits: 7 | 8; stop_bits: 1 | 2; parity: 'none' | 'even' | 'odd'; flow_control: 'none' | 'hardware';
  weight_pick: number; reverse_digits: boolean; usb_vendor_id: number | null; usb_product_id: number | null;
}
export const DEFAULT_SCALE: ScaleSettingsRow = { enabled: false, baud_rate: 9600, data_bits: 8, stop_bits: 1, parity: 'none', flow_control: 'none', weight_pick: 1, reverse_digits: false, usb_vendor_id: null, usb_product_id: null };
const COLS = 'enabled, baud_rate, data_bits, stop_bits, parity, flow_control, weight_pick, reverse_digits, usb_vendor_id, usb_product_id';

/** The unit's indicator settings; a unit that never set them gets the defaults with `enabled: false` (nothing auto-connects). */
export async function getScaleSettings(unit: string): Promise<ScaleSettingsRow> {
  const { data, error } = await supabase.from('scale_settings').select(COLS).eq('dairy_unit_id', unit).maybeSingle();
  if (error) throw error;
  return (data as ScaleSettingsRow | null) ?? DEFAULT_SCALE;
}

const oneOf = <T>(v: unknown, allowed: readonly T[], what: string): T => { if (!allowed.includes(v as T)) throw new MfgError(`${what} is not valid.`, 400); return v as T; };
const intIn = (v: unknown, lo: number, hi: number, what: string) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new MfgError(`${what} must be a whole number from ${lo} to ${hi}.`, 400); return n; };
const optId = (v: unknown, what: string) => (v == null || v === '' ? null : intIn(v, 0, 65535, what));

export async function saveScaleSettings(unit: string, by: string, b: Record<string, unknown>): Promise<ScaleSettingsRow> {
  const row: ScaleSettingsRow = {
    enabled: b.enabled !== false,
    baud_rate: intIn(b.baud_rate, 300, 921600, 'Baud rate'),
    data_bits: oneOf(Number(b.data_bits), [7, 8] as const, 'Data bits'),
    stop_bits: oneOf(Number(b.stop_bits), [1, 2] as const, 'Stop bits'),
    parity: oneOf(b.parity, ['none', 'even', 'odd'] as const, 'Parity'),
    flow_control: oneOf(b.flow_control, ['none', 'hardware'] as const, 'Flow control'),
    weight_pick: intIn(b.weight_pick ?? 1, 1, 4, 'Weight number'),
    reverse_digits: b.reverse_digits === true,
    usb_vendor_id: optId(b.usb_vendor_id, 'USB vendor id'),
    usb_product_id: optId(b.usb_product_id, 'USB product id'),
  };
  const { error } = await supabase.from('scale_settings').upsert({ dairy_unit_id: unit, ...row, updated_at: new Date().toISOString(), updated_by: by }, { onConflict: 'dairy_unit_id' });
  if (error) throw error;
  return row;
}
