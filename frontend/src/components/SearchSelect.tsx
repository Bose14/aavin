import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import type { SearchOption } from '../lib/searchOptions';

interface Props {
  value: string;
  onChange: (value: string) => void;
  options: SearchOption[];
  /** Shown when nothing is chosen. When set, the empty choice is also listed so the value can be cleared. */
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  style?: CSSProperties;
  className?: string;
  ariaLabel?: string;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * A dropdown with a search box built in: click it (or tab to it), type part of a name or number, press Enter.
 * Drop-in replacement for a <select> that lists many items (tankers, BMCs, destinations, products).
 */
export default function SearchSelect({ value, onChange, options, placeholder = 'Select…', required, disabled, style, className, ariaLabel }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const chosen = options.find((o) => o.value === value) ?? null;
  const shown = useMemo(() => {
    const q = norm(query);
    return q ? options.filter((o) => norm(o.label).includes(q)) : options;
  }, [options, query]);

  const place = () => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const up = window.innerHeight - r.bottom < 260 && r.top > 260;
    setRect({ top: up ? r.top : r.bottom, left: r.left, width: Math.max(r.width, 200), up });
  };

  const openList = () => {
    if (disabled) return;
    place();
    setQuery('');
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const close = () => { setOpen(false); setQuery(''); };
  const pick = (o: SearchOption | undefined) => {
    if (!o || o.disabled) return;
    onChange(o.value);
    close();
  };

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !list.current?.contains(t)) close();
    };
    const move = () => place();
    document.addEventListener('mousedown', away);
    window.addEventListener('resize', move);
    window.addEventListener('scroll', move, true);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('resize', move);
      window.removeEventListener('scroll', move, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); openList(); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(shown.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(shown[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') close();
  };

  const base: CSSProperties = {
    width: '100%', padding: '6px 8px', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: '0.88rem',
    background: disabled ? '#f1f5f9' : '#fff', boxSizing: 'border-box', ...style,
  };

  return (
    <div ref={box} style={{ position: 'relative', width: style?.width ?? '100%' }} className={className}>
      <input
        ref={field}
        style={{ ...base, width: '100%', paddingRight: 22, cursor: disabled ? 'not-allowed' : 'text' }}
        value={open ? query : chosen?.label ?? ''}
        placeholder={open ? 'Type to search…' : placeholder}
        onChange={(e) => { setQuery(e.target.value); setActive(0); if (!open) openList(); }}
        onFocus={openList}
        onClick={() => { if (!open) openList(); }}
        onKeyDown={onKey}
        onBlur={close}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        role="combobox"
        aria-autocomplete="list"
        autoComplete="off"
        // a plain required text box would block submit while the typed text is only a search
        required={required && !value}
      />
      <span aria-hidden style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 10, color: '#64748b', pointerEvents: 'none' }}>▼</span>
      {open && rect && (
        <ul
          ref={list}
          role="listbox"
          onMouseDown={(e) => e.preventDefault()} // scrolling the list must not blur the box
          style={{
            position: 'fixed', left: rect.left, width: rect.width, zIndex: 10000, margin: 0, padding: 2, listStyle: 'none',
            top: rect.up ? undefined : rect.top, bottom: rect.up ? window.innerHeight - rect.top : undefined,
            maxHeight: 240, overflowY: 'auto', background: '#fff', border: '1px solid #94a3b8', borderRadius: 4, boxShadow: '0 6px 18px rgba(15,23,42,0.18)',
          }}
        >
          {shown.length === 0 && <li style={{ padding: '6px 10px', color: '#64748b', fontSize: '0.85rem' }}>No match</li>}
          {shown.map((o, i) => (
            <li
              key={o.value || '__empty'}
              role="option"
              aria-selected={o.value === value}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }}
              onMouseEnter={() => setActive(i)}
              style={{
                padding: '5px 10px', fontSize: '0.88rem', cursor: o.disabled ? 'not-allowed' : 'pointer', borderRadius: 3,
                color: o.disabled ? '#94a3b8' : '#0f172a', fontWeight: o.value === value ? 700 : 400,
                background: i === active ? '#e0f2fe' : 'transparent',
              }}
            >
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
