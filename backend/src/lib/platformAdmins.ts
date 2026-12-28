import { supabase } from '../supabase';

/** Auth ids of the super admins. Dairy admins must neither see nor change these accounts. */
export async function superAdminAuthIds(): Promise<Set<string>> {
  const { data, error } = await supabase.from('platform_admins').select('auth_user_id');
  // fail closed: without the list a dairy admin could reach a super admin account
  if (error) throw new Error(`Could not check the account: ${error.message}`);
  return new Set(((data ?? []) as { auth_user_id: string }[]).map((r) => String(r.auth_user_id)));
}
