/** Health alerts and onboarding readiness of one dairy, from what the overview already knows. Pure functions. */
export interface HealthInput {
  paused: boolean; paused_reason: string | null;
  admins: number; bmcs: number; signed_in_ever: boolean;
  sync_status: string | null;
  agents: number; agents_offline: number;
  /** ISO dates (yyyy-mm-dd) */
  last_milk: string | null; last_activity: string | null; today: string;
  unchecked_loads: number;
  portal_on: boolean; portal_code: boolean;
}

export interface Alert { level: 'high' | 'warn' | 'info'; text: string }

const daysSince = (date: string, today: string) => Math.round((Date.parse(today) - Date.parse(date.slice(0, 10))) / 86_400_000);

export function healthAlerts(d: HealthInput): Alert[] {
  const out: Alert[] = [];
  if (d.paused) out.push({ level: 'info', text: d.paused_reason ? `Paused: ${d.paused_reason}` : 'Paused' });
  if (!d.admins) out.push({ level: 'high', text: 'No active admin login' });
  if (d.sync_status === 'failed') out.push({ level: 'high', text: 'Last portal sync failed' });
  if (d.agents_offline) out.push({ level: 'warn', text: `${d.agents_offline} of ${d.agents} plant agents offline` });
  // a dairy that never recorded anything is still being set up: readiness covers it
  if (!d.paused && d.last_milk && daysSince(d.last_milk, d.today) >= 2) out.push({ level: 'warn', text: `No portal milk for ${daysSince(d.last_milk, d.today)} days` });
  if (!d.paused && d.last_activity && daysSince(d.last_activity, d.today) >= 3) out.push({ level: 'warn', text: `No entries for ${daysSince(d.last_activity, d.today)} days` });
  if (d.unchecked_loads) out.push({ level: 'warn', text: `${d.unchecked_loads} tanker load(s) without QC for over 2 days` });
  return out;
}

export interface Readiness { done: number; total: number; missing: string[] }

export function readiness(d: HealthInput): Readiness {
  const steps: Array<[string, boolean]> = [
    ['Admin login', d.admins > 0],
    ['BMCs added', d.bmcs > 0],
    ['Someone has signed in', d.signed_in_ever],
    ['Milk or entries recorded', !!(d.last_milk || d.last_activity)],
  ];
  if (d.portal_on) steps.push(['Portal union code', d.portal_code]);
  return { done: steps.filter(([, ok]) => ok).length, total: steps.length, missing: steps.filter(([, ok]) => !ok).map(([label]) => label) };
}
