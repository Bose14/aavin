import type { Router } from 'express';

/** Refuse malformed ids in the URL (e.g. /mfg/batches/abc) with a 400 before any query runs. */
export function numericParams(router: Router, ...names: string[]): void {
  for (const name of names) {
    router.param(name, (_req, res, next, value) => {
      if (!/^\d{1,18}$/.test(String(value))) { res.status(400).json({ error: `Invalid ${name}` }); return; }
      next();
    });
  }
}
