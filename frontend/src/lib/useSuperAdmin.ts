import { useEffect, useState } from 'react';
import { cachedGet, STALE } from './cachedGet';

export interface SuperMe { is_super_admin: boolean; dairy_unit_id: string }

/** Whether this login is a super admin. */
export function useSuperAdmin(enabled: boolean) {
  const [me, setMe] = useState<SuperMe | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void (async () => {
      try {
        const res = await cachedGet<SuperMe>('/super/me', undefined, STALE.reference);
        if (!live || !res.data?.is_super_admin) return;
        setMe(res.data);
      } catch { /* not a super admin, or the server is away: the ordinary menu stays */ }
    })();
    return () => { live = false; };
  }, [enabled]);
  return { me: enabled ? me : null };
}
