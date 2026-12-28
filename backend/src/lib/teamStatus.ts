import { supabase } from '../supabase';

/** Team on/off switches of one dairy: code → active. A team that is not listed follows the platform default. */
export async function unitTeamStatus(dairyUnitId: string): Promise<Map<string, boolean>> {
  const { data, error } = await supabase.from('dairy_team_status').select('team_code, active').eq('dairy_unit_id', dairyUnitId);
  if (error) console.warn('[teamStatus]', error.message);
  return new Map(((data ?? []) as { team_code: string; active: boolean }[]).map((r) => [r.team_code, r.active]));
}

export async function setUnitTeamStatus(dairyUnitId: string, code: string, active: boolean): Promise<void> {
  const { error } = await supabase
    .from('dairy_team_status')
    .upsert({ dairy_unit_id: dairyUnitId, team_code: code, active, updated_at: new Date().toISOString() }, { onConflict: 'dairy_unit_id,team_code' });
  if (error) throw new Error(`Could not update team ${code}: ${error.message}`);
}
