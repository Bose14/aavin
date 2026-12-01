import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from './api';

/** Set when a plant page is shown as an overlay on top of the tanker details (instead of as its own page). */
export interface EmbeddedEdit {
  stage: string;
  tripId: string;
  /** Called once the edit form has been closed (saved or cancelled). */
  onDone: () => void;
}

/**
 * Admin "Edit" from the tanker details. The stage's form opens with the values already saved, either
 * from a link (/admin/gate?edit=<stage>&trip=<id>) or, when `embedded` is given, as an overlay.
 */
export function useEditDeepLink(
  tankers: any[],
  loading: boolean,
  openers: Record<string, (trip: any, isEdit: boolean) => void>,
  embedded?: EmbeddedEdit,
) {
  const [params, setParams] = useSearchParams();
  const stage = embedded?.stage ?? params.get('edit');
  const tripId = embedded?.tripId ?? params.get('trip');
  const openedFor = useRef('');

  useEffect(() => {
    if (!stage || !tripId || loading) return;
    const open = openers[stage];
    if (!open) return;
    const key = `${stage}:${tripId}`;
    if (embedded && openedFor.current === key) return;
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
      if (embedded) openedFor.current = key;
      else setParams({}, { replace: true });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, tripId, loading, tankers]);
}

/** In overlay mode: tells the host once the form that was opened has been closed again. */
export function useEmbeddedDone(anyOpen: boolean, embedded?: EmbeddedEdit) {
  const seen = useRef(false);
  useEffect(() => {
    if (!embedded) return;
    if (anyOpen) seen.current = true;
    else if (seen.current) { seen.current = false; embedded.onDone(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyOpen]);
}
