import type { Request, Response, NextFunction } from 'express';

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.profile?.is_super_admin) {
    res.status(403).json({ error: 'Super Admin access required' });
    return;
  }
  next();
}
