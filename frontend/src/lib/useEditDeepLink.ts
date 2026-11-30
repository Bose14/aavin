import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from './api';

/**
 * Admin "Edit" from the tanker details: the plant page is opened as /admin/gate?edit=<stage>&trip=<id>.
 * This opens that stage's form with the values already saved, then clears the link.
 */
export function useEditDeepLink(
  tankers: any[],
  loading: boolean,
  openers: Record<string, (trip: any, isEdit: boolean) => void>,
) {
  const [params, setParams] = useSearchParams();
  const stage = params.get('edit');
  const tripId = params.get('trip');

  useEffect(() => {
    if (!stage || !tripId || loading) return;
    const open = openers[stage];
    if (!open) return;
    let cancelled = false;
    void (async () => {
      let trip = tankers.find((t) => String(t.id) === tripId);
      if (!trip) {
        try {
          trip = (await api.get(`/tanker/${tripId}`)).data;
        } catch {
          trip = undefined;
        }
      }
      if (cancelled || !trip) return;
      open(trip, true);
      setParams({}, { replace: true });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, tripId, loading, tankers]);
}
