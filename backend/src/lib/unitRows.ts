import { supabase } from '../supabase';
import type { Row } from './json';

export const BASE_COLUMNS = 'id, name, is_active, paused_reason, features, announcement';
const V2_COLUMNS = 'paused_until, announcement_until, portal_union_code';

/** Dairy rows with their control columns. `v2` is false until the super admin v2 migration has run. */
export async function unitRows(columns = BASE_COLUMNS, id?: string): Promise<{ rows: Row[]; v2: boolean }> {
  const read = (cols: string) => {
    const q = supabase.from('dairy_units').select(cols).order('id');
    return id ? q.eq('id', id) : q;
  };
  let res = await read(`${columns}, ${V2_COLUMNS}`);
  const v2 = res.error?.code !== '42703';
  if (!v2) res = await read(columns);
  if (res.error) throw new Error(res.error.message);
  return { rows: (res.data ?? []) as unknown as Row[], v2 };
}
