/** The dairy a super admin is looking into (view only). Kept for this browser tab. */
export interface ViewedDairy { id: string; name: string }

const KEY = 'aavin.viewDairy';

export function getViewedDairy(): ViewedDairy | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as ViewedDairy | null;
    return v && v.id ? v : null;
  } catch { return null; }
}

export function clearViewedDairy(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* storage blocked: nothing was saved */ }
}

/** Switches dairy and reloads the app, so nothing read for the previous dairy stays on screen or in the cache. */
export function openDairy(dairy: ViewedDairy | null, path = '/admin/tanker'): void {
  if (dairy) sessionStorage.setItem(KEY, JSON.stringify(dairy));
  else clearViewedDairy();
  window.location.assign(path);
}
