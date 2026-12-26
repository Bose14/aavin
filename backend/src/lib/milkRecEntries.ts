/**
 * The figures of the Milk Disposal Account that no other screen records: tank-wise silo stock, waiting tankers,
 * sachet curd pouches and the two "BMCs to other union" lines of the summary. Typed once per day.
 */
import { supabase } from '../supabase';
import { DATE_RE } from './common';
import { MfgError, assertDayOpen, audit } from './mfgStore';
import { parseEntries, type MilkRecEntries } from './milkRec';

const TABLE = 'milk_rec_entries';
/** The table is not there until its migration has been run. */
const missingTable = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205';
const NOT_SET_UP = 'These entries are not set up yet. The database change for them has to be run first.';

export async function getEntries(unit: string, date: string): Promise<{ ready: boolean; entries: MilkRecEntries }> {
  const { data, error } = await supabase.from(TABLE).select('data').eq('dairy_unit_id', unit).eq('entry_date', date).maybeSingle();
  if (missingTable(error)) return { ready: false, entries: parseEntries({}) };
  if (error) throw new Error(error.message);
  return { ready: true, entries: parseEntries((data?.data ?? {}) as Record<string, unknown>) };
}

export async function saveEntries(unit: string, userId: string, userName: string, date: string, body: Record<string, unknown>) {
  if (!DATE_RE.test(date)) throw new MfgError('Choose the date.');
  await assertDayOpen(unit, date);
  let data: MilkRecEntries;
  try { data = parseEntries(body); } catch (err) { if (err instanceof RangeError) throw new MfgError(err.message); throw err; }
  const { error } = await supabase.from(TABLE).upsert(
    { dairy_unit_id: Number(unit), entry_date: date, data, updated_by: Number(userId), updated_at: new Date().toISOString() },
    { onConflict: 'dairy_unit_id,entry_date' },
  );
  if (missingTable(error)) throw new MfgError(NOT_SET_UP);
  if (error) throw new Error(error.message);
  await audit(unit, TABLE, Number(date.replace(/-/g, '')), 'SAVE', null, null, userId, userName, { date, ...data });
  return { ok: true };
}
