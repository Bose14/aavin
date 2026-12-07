import type { Request } from 'express';

/** Matches no BMC, so a BMC login without a BMC can never see anyone's data. */
const NO_BMC = '0';

/**
 * Which BMC a request is limited to. A BMC login only ever sees its own BMC (whatever it asks for);
 * other roles may narrow to `requested` or see every BMC (null).
 */
export function bmcFilter(req: Request, requested?: string | null): string | null {
  if (req.profile.role === 'bmc') return req.profile.bmc_id ? String(req.profile.bmc_id) : NO_BMC;
  return requested ? String(requested) : null;
}
