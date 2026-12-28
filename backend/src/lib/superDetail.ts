/** What the super admin reads about one dairy without opening it. */
import { supabase } from '../supabase';
import { listAgents } from './agentKeys';
import { unitTeamStatus } from './teamStatus';
import type { Row } from './json';

export async function diagnostics(unit: string) {
  const [runs, agents, teams, own] = await Promise.all([
    supabase.from('portal_sync_runs').select('id, status, range_from, range_to, fetched, inserted, updated, error, started_at, finished_at')
      .eq('dairy_unit_id', unit).order('id', { ascending: false }).limit(10),
    listAgents(unit),
    supabase.from('teams').select('code, name, active').order('id'),
    unitTeamStatus(unit),
  ]);
  if (runs.error) throw new Error(runs.error.message);
  if (teams.error) throw new Error(teams.error.message);
  return {
    runs: runs.data ?? [],
    agents: agents.filter((a) => !(a as Row).revoked_at),
    teams: ((teams.data ?? []) as Array<{ code: string; name: string; active: boolean }>)
      .map((t) => ({ code: t.code, name: t.name, active: t.code === 'ADMIN' || (own.get(t.code) ?? t.active !== false) })),
  };
}
