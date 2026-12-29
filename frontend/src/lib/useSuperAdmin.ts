import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import api from './api';
import { queryClient } from './queryClient';
import { STALE } from './cachedGet';

export interface SuperMe { is_super_admin: boolean; dairy_unit_id: string }

/** Whether this login is a super admin (cached per auth user id). */
export function useSuperAdmin(enabled: boolean) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [state, setState] = useState<{ forUser: string | null; me: SuperMe | null; loading: boolean }>({
    forUser: null,
    me: null,
    loading: enabled && !!userId,
  });

  useEffect(() => {
    if (!enabled || !userId) return;
    let live = true;
    setState((prev) => (prev.forUser === userId ? prev : { forUser: userId, me: null, loading: true }));
    void (async () => {
      try {
        const data = await queryClient.fetchQuery({
          queryKey: ['super-me', userId],
          queryFn: async () => (await api.get<SuperMe>('/super/me')).data,
          staleTime: STALE.reference,
        });
        if (!live) return;
        setState({ forUser: userId, me: data?.is_super_admin ? data : null, loading: false });
      } catch {
        if (!live) return;
        setState({ forUser: userId, me: null, loading: false });
      }
    })();
    return () => { live = false; };
  }, [enabled, userId]);

  if (!enabled || !userId) return { me: null, loading: false };
  return {
    me: state.forUser === userId ? state.me : null,
    loading: state.forUser !== userId || state.loading,
  };
}
