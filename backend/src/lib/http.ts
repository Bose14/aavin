import type { Request, Response } from 'express';

/** An error that is safe to show to the person: it carries the HTTP status to answer with. */
export interface HttpError extends Error { status: number }

/**
 * Standard error answer for route handlers. Errors the code raised on purpose (MfgError, TransferError, ...)
 * pass their message and status through; anything else is logged and answered with a generic 500 so
 * database or stack details never reach the browser.
 */
export function fail(res: Response, req: Request, err: unknown, ...known: Array<abstract new (...args: never[]) => HttpError>): void {
  if (known.some((k) => err instanceof k)) {
    const e = err as HttpError;
    console.warn('[api]', req.method, req.originalUrl, e.message);
    res.status(e.status).json({ error: e.message });
    return;
  }
  console.error('[api]', req.method, req.originalUrl, (err as Error)?.message);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}
