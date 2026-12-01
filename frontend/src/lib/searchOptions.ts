export interface SearchOption { value: string; label: string; disabled?: boolean }

/** Options for a SearchSelect from a list, with an optional empty choice first. */
export function toOptions<T>(items: T[], value: (t: T) => string, label: (t: T) => string, empty?: string): SearchOption[] {
  const base = items.map((t) => ({ value: value(t), label: label(t) }));
  return empty != null ? [{ value: '', label: empty }, ...base] : base;
}
