import type { Request, Response, NextFunction } from 'express';
import type { UnitFeatureKey } from '../lib/unitFeatures';

/** Refuses a module the super admin switched off for the signed-in dairy. */
export function requireFeature(feature: UnitFeatureKey) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.profile.is_super_admin && req.profile.unit_features?.[feature] === false) {
      res.status(403).json({ error: 'This feature is currently disabled for your dairy unit.' });
      return;
    }
    next();
  };
}
