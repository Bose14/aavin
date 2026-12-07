import type { Request, Response, NextFunction, RequestHandler } from 'express';

interface Options {
  /** Requests allowed per window, per client. */
  max: number;
  windowMs?: number;
  /** Requests for which the limit does not apply (health checks, plain reads, ...). */
  skip?: (req: Request) => boolean;
}

/**
 * Fixed-window limit per client address, kept in memory (one backend instance).
 * Answers 429 with Retry-After once a client goes over.
 */
export function rateLimit({ max, windowMs = 60_000, skip }: Options): RequestHandler {
  const hits = new Map<string, { count: number; reset: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    if (skip?.(req)) { next(); return; }
    const now = Date.now();
    const key = req.ip ?? 'unknown';
    const entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      hits.set(key, { count: 1, reset: now + windowMs });
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      res.status(429).json({ error: 'Too many requests — please slow down' });
      return;
    }
    next();
  };
}
