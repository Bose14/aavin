import { supabase } from '../supabase';
import { MfgError } from './mfgStore';
import { num } from './common';

interface LedgerLike { product_id: number; qty_l?: number | null }

/**
 * The database checks stock in KG. For a litre product (whole milk, skim, cream ...) the person works in Lit, so a "not enough stock"
 * message from the posting calls is rewritten in Lit: "Whole Milk ... (1,200 Lit available, 1,500 Lit needed)". Other messages pass through.
 */
export async function inProductUnit(unit: string, message: string, ledger: LedgerLike[]): Promise<string> {
  const m = /^Not enough (.+) in stock \(([\d.,-]+) KG available(?:, ([\d.,-]+) KG needed)?\)$/.exec(message);
  if (!m) return message;
  const { data: p } = await supabase.from('production_products').select('id, unit').eq('dairy_unit_id', unit).eq('name', m[1]).maybeSingle();
  if (!p || String(p.unit).toLowerCase() !== 'l') return message;
  const { data: rows } = await supabase.from('v_mfg_stock').select('qty_l').eq('dairy_unit_id', unit).eq('product_id', p.id);
  const have = (rows ?? []).reduce((a, r) => a + num(r.qty_l), 0);
  const need = -ledger.filter((l) => Number(l.product_id) === Number(p.id) && num(l.qty_l) < 0).reduce((a, l) => a + num(l.qty_l), 0);
  const whole = (v: number) => Math.round(v).toLocaleString('en-IN');
  return `Not enough ${m[1]} in stock (${whole(have)} Lit available${need > 0 ? `, ${whole(need)} Lit needed` : ''})`;
}

/** The error thrown for a failed posting call: shortages are shown in the product's own unit. */
export async function postingError(unit: string, error: { code?: string; message: string }, ledger: LedgerLike[]): Promise<Error> {
  if (error.code === 'P0001') return new MfgError(await inProductUnit(unit, error.message, ledger));
  return new Error(error.message);
}
