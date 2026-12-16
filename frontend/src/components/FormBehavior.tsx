import { useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from './UiPrimitives';

/**
 * Behaviour shared by every form, installed once (App.tsx) so no page has to repeat it:
 *  1. Enter in a field moves to the next field of the same form; Enter in the last field submits.
 *  2. Submitting a form asks for confirmation first (`data-no-confirm` on a <form> opts out; the login form does).
 *  3. Decimal number inputs keep at most 2 decimals (more only where the input's own `step` is finer, e.g. 0.00001).
 */

const FIELD = 'input, select, textarea';
const SKIP_TYPES = new Set(['hidden', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'range', 'color', 'image']);

export function maxDecimals(el: HTMLInputElement): number {
  const explicit = Number(el.dataset.decimals);
  if (Number.isInteger(explicit) && explicit >= 0) return explicit;
  const step = el.getAttribute('step');
  const fromStep = step && /^\d*\.(\d+)$/.test(step) ? step.split('.')[1].length : 0;
  return Math.max(2, fromStep);
}

/** `3.14159` → `3.14`. Text without too many decimals comes back unchanged. */
export function limitDecimals(value: string, decimals: number): string {
  const m = value.match(/^(-?\d*)\.(\d+)$/);
  if (!m || m[2].length <= decimals) return value;
  return decimals === 0 ? m[1] : `${m[1]}.${m[2].slice(0, decimals)}`;
}

function isDecimalInput(el: EventTarget | null): el is HTMLInputElement {
  return el instanceof HTMLInputElement && (el.type === 'number' || el.inputMode === 'decimal');
}

function usable(el: HTMLElement): boolean {
  if (el.matches(':disabled') || el.getAttribute('readonly') != null || el.tabIndex < 0) return false;
  if (el instanceof HTMLInputElement && SKIP_TYPES.has(el.type)) return false;
  return el.offsetParent !== null;
}

/** The field after `from` inside its form (or entry grid), or null when it is the last one. */
export function nextField(from: HTMLElement): HTMLElement | null {
  const scope = from.closest('form') ?? from.closest('.data-grid');
  if (!scope) return null;
  const fields = Array.from(scope.querySelectorAll<HTMLElement>(FIELD)).filter((f) => f === from || usable(f));
  const at = fields.indexOf(from);
  return at >= 0 && at < fields.length - 1 ? fields[at + 1] : null;
}

export default function FormBehavior() {
  const [pending, setPending] = useState<{ form: HTMLFormElement; submitter: HTMLElement | null } | null>(null);
  const approved = useRef<WeakSet<HTMLFormElement>>(new WeakSet());
  const rewriting = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target;
      if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return;
      if (el instanceof HTMLInputElement && SKIP_TYPES.has(el.type)) return;
      const next = nextField(el);
      if (!next) return; // last field: the browser submits the form
      e.preventDefault();
      next.focus();
      if (next instanceof HTMLInputElement && typeof next.select === 'function' && !['date', 'time', 'datetime-local', 'month', 'week'].includes(next.type)) {
        try { next.select(); } catch { /* some input types cannot select */ }
      }
    };

    const onSubmit = (e: SubmitEvent) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (approved.current.has(form)) { approved.current.delete(form); return; }
      if (form.hasAttribute('data-no-confirm') || form.closest('[data-no-confirm]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setPending({ form, submitter: e.submitter });
    };

    const onInput = (e: Event) => {
      if (rewriting.current) return;
      const el = e.target;
      if (!isDecimalInput(el)) return;
      const limited = limitDecimals(el.value, maxDecimals(el));
      if (limited === el.value) return;
      // Hand the page the shortened value instead of the typed one
      e.stopImmediatePropagation();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(el, limited);
      rewriting.current = true;
      try { el.dispatchEvent(new Event('input', { bubbles: true })); } finally { rewriting.current = false; }
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('input', onInput, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('submit', onSubmit, true);
      document.removeEventListener('input', onInput, true);
    };
  }, []);

  const confirm = () => {
    if (!pending) return;
    const { form, submitter } = pending;
    setPending(null);
    if (!form.isConnected) return;
    approved.current.add(form);
    if (submitter && submitter.isConnected && form.contains(submitter)) form.requestSubmit(submitter as HTMLButtonElement);
    else form.requestSubmit();
  };

  return (
    <ConfirmDialog
      open={pending != null}
      title="Confirm submit"
      message="Please check the details. Do you want to submit this form?"
      confirmLabel="Yes, submit"
      zIndex={100000}
      onConfirm={confirm}
      onCancel={() => setPending(null)}
    />
  );
}
