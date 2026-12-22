import { supabase } from '../supabase';
import { MfgError } from './mfgStore';

export interface ScaleSettingsRow {
  enabled: boolean; baud_rate: number; data_bits: 7 | 8; stop_bits: 1 | 2; parity: 'none' | 'even' | 'odd'; flow_control: 'none' | 'hardware';
  weight_pick: number; reverse_digits: boolean; usb_vendor_id: number | null; usb_product_id: number | null;
  start_char: string; end_char: string; consistency_count: number; receive_timeout_s: number; dtr: boolean; rts: boolean;
}
export const DEFAULT_SCALE: ScaleSettingsRow = { enabled: false, baud_rate: 9600, data_bits: 8, stop_bits: 1, parity: 'none', flow_control: 'none', weight_pick: 1, reverse_digits: false, usb_vendor_id: null, usb_product_id: null, start_char: '', end_char: '\\r', consistency_count: 5, receive_timeout_s: 0, dtr: true, rts: false };
const COLS = 'enabled, baud_rate, data_bits, stop_bits, parity, flow_control, weight_pick, reverse_digits, usb_vendor_id, usb_product_id, start_char, end_char, consistency_count, receive_timeout_s, dtr, rts';

/** The unit's indicator settings; a unit that never set them gets the defaults with `enabled: false` (nothing auto-connects). */
export async function getScaleSettings(unit: string): Promise<ScaleSettingsRow> {
  const { data, error } = await supabase.from('scale_settings').select(COLS).eq('dairy_unit_id', unit).maybeSingle();
  if (error) throw error;
  return (data as ScaleSettingsRow | null) ?? DEFAULT_SCALE;
}

const oneOf = <T>(v: unknown, allowed: readonly T[], what: string): T => { if (!allowed.includes(v as T)) throw new MfgError(`${what} is not valid.`, 400); return v as T; };
const intIn = (v: unknown, lo: number, hi: number, what: string) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new MfgError(`${what} must be a whole number from ${lo} to ${hi}.`, 400); return n; };
const chars = (v: unknown, what: string) => { const t = String(v ?? ''); if (t.length > 12) throw new MfgError(`${what} is too long.`, 400); return t; };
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
    start_char: chars(b.start_char, 'Start character'),
    end_char: chars(b.end_char, 'End character'),
    consistency_count: intIn(b.consistency_count ?? 5, 1, 1000, 'Consistency count'),
    receive_timeout_s: intIn(b.receive_timeout_s ?? 0, 0, 3600, 'Receive timeout'),
    dtr: b.dtr !== false,
    rts: b.rts === true,
  };
  const { error } = await supabase.from('scale_settings').upsert({ dairy_unit_id: unit, ...row, updated_at: new Date().toISOString(), updated_by: by }, { onConflict: 'dairy_unit_id' });
  if (error) throw error;
  return row;
}
