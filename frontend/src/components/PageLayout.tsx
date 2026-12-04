import type { ReactNode } from 'react';

/** Standard page wrapper: same padding, max width and spacing on every screen. */
export function Page({ children, width = 'standard', embedded = false }: { children: ReactNode; width?: 'standard' | 'narrow'; embedded?: boolean }) {
  return <div className={`page motion-page${width === 'narrow' ? ' page--narrow' : ''}${embedded ? ' page--embedded-edit' : ''}`}>{children}</div>;
}

/** Standard page header: one title style, optional subtitle, actions on the right. */
export function PageHeader({ title, subtitle, children }: { title: ReactNode; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}
