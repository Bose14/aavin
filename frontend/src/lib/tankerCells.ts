/** The cells of a tanker follow how it was created: 1 cell = FC, 2 cells = FC + BC, 3 cells = FC + MC + BC. */
export const ALL_CELLS = ['FC', 'MC', 'BC'];

/** The cell keys a tanker has, in order; every cell while no tanker is chosen. */
export function tankerCellKeys(t?: { cells?: Array<{ cell_key: string }> } | null): string[] {
  const keys = (t?.cells ?? []).map((c) => String(c.cell_key).toUpperCase());
  const own = ALL_CELLS.filter((k) => keys.includes(k));
  return own.length > 0 ? own : ALL_CELLS;
}

/** Rows typed for another tanker: a row in a cell this tanker lacks moves to a free cell it has, or is dropped when none is left. */
export function fitRowsToCells<T extends { cell: string }>(rows: T[], allowed: string[]): T[] {
  const used = new Set(rows.filter((r) => allowed.includes(r.cell)).map((r) => r.cell));
  const out: T[] = [];
  for (const r of rows) {
    if (allowed.includes(r.cell)) { out.push(r); continue; }
    const free = allowed.find((k) => !used.has(k));
    if (!free) continue;
    used.add(free);
    out.push({ ...r, cell: free });
  }
  return out.length > 0 ? out : rows.slice(0, 1).map((r) => ({ ...r, cell: allowed[0] }));
}

/** The back cell is stored as BC but is read as RC (rear compartment) everywhere on screen. */
export const cellName = (cell: unknown): string => String(cell ?? '').replace(/\bBC\b/g, 'RC');
