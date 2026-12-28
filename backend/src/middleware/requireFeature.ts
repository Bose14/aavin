import type { Request, Response, NextFunction } from 'express';
import { isFeatureEnabled } from '../lib/unitFeatures';
import type { UnitFeatureKey } from '../lib/unitFeatures';

export function requireFeature(feature: UnitFeatureKey) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.profile?.is_super_admin) {
      next();
      return;
    }
    if (!isFeatureEnabled(req.profile?.unit_features, feature)) {
      res.status(403).json({ error: 'This feature is currently disabled for your dairy unit.' });
      return;
    }
    next();
  };
}
