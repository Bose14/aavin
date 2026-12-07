import { timingSafeEqual } from 'node:crypto';

/** True only when CRON_SECRET is set on the server and the caller sent exactly that value. */
export function cronSecretMatches(given: string | undefined, expected: string | undefined = process.env.CRON_SECRET): boolean {
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
