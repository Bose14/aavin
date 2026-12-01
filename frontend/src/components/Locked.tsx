import type { ReactNode } from 'react';

/** Greys out and disables the fields inside when they cannot be changed (shown in the edit forms only). */
export function Locked({ when, children }: { when: boolean; children: ReactNode }) {
  return (
    <fieldset disabled={when} className={when ? 'locked-field' : undefined} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      {children}
    </fieldset>
  );
}
