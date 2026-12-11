/**
 * Data for the "Quantity And Quality Reconciliation Report": for each tanker, what every BMC sent,
 * what the union acknowledged per cell, and what was acknowledged back to each BMC.
 */

export interface ReconLoading {
  bmc_id: string | number;
  dc_number: string;
  advice_no?: string | null;
  cell_key: string;
  quantity_litres: number | string;
  fat_pct: number | string | null;
  snf_pct: number | string | null;
  dispatch_at?: string | null;
  id?: number | string;
}

export interface ReconAck {
  bmc_id: string | number;
  dc_number: string;
  ack_litres: number | string;
  ack_fat_pct: number | string;
  ack_snf_pct: number | string;
}

export interface ReconQuality {
  cell?: string;
  fat?: number | string;
  snf?: number | string;
  temp?: number | string;
  mbrt?: string;
}

export interface ReconTripInput {
  trip_id: string;
  trip_date: string;
  vehicle_number: string;
  loadings: ReconLoading[];
  acks: ReconAck[];
  received_quality: unknown;
}

export interface ReconLine {
  cell: string;
  bmc_name: string;
  dc_number: string;
  /** The BMC's advice number, shown on every cell line in place of the DC number */
  advice_no: string;
  litres: number;
  fat: number;
  snf: number;
  /** Ack at union: only on the last line of each cell */
  union: { litres: number; fat: number; snf: number; temp: number | null; mbrt: string } | null;
  /** Ack to BMC: one entry per BMC (all its cells together), on the BMC's last line */
  to_bmc: { litres: number; fat: number; snf: number } | null;
  /** True when this line belongs to a BMC whose Ack to BMC block closes on a later line (merged cells) */
  to_bmc_merged: boolean;
}

export interface ReconTanker {
  trip_id: string;
  trip_date: string;
  vehicle_number: string;
  dc_number: string;
  lines: ReconLine[];
}

const CELL_ORDER: Record<string, number> = { FC: 0, MC: 1, BC: 2 };
const n = (v: unknown) => (v == null || v === '' || Number.isNaN(Number(v)) ? 0 : Number(v));

type SortedRow = { cell: string; bmc_id: string; dc: string };

/**
 * Cells stay in FC, MC, BC order, but a BMC sent from two cells is placed at the end of the first cell and the
 * start of the next one, so its Ack to BMC block can be a single merged row. Only one BMC can touch each
 * cell boundary; any others keep their normal place.
 */
function keepBmcCellsTogether<T extends SortedRow>(rows: T[]): T[] {
  const cells: T[][] = [];
  for (const r of rows) {
    const last = cells[cells.length - 1];
    if (last && last[0].cell === r.cell) last.push(r);
    else cells.push([r]);
  }
  const key = (r: SortedRow) => `${r.bmc_id}|${r.dc}`;
  for (let i = 0; i + 1 < cells.length; i++) {
    const next = new Set(cells[i + 1].map(key));
    const shared = cells[i].map(key).find((k) => next.has(k));
    if (!shared) continue;
    cells[i] = [...cells[i].filter((r) => key(r) !== shared), ...cells[i].filter((r) => key(r) === shared)];
    cells[i + 1] = [...cells[i + 1].filter((r) => key(r) === shared), ...cells[i + 1].filter((r) => key(r) !== shared)];
  }
  return cells.flat();
}

export function buildReconciliation(trips: ReconTripInput[], bmcNames: Map<string, string>): ReconTanker[] {
  const out: ReconTanker[] = [];
  for (const t of trips) {
    if (t.loadings.length === 0) continue;
    const nameOf = (id: string | number) => bmcNames.get(String(id)) ?? `BMC ${id}`;

    // One row per (cell, BMC, DC)
    const rowsMap = new Map<string, { cell: string; bmc_id: string; dc: string; advice: string; litres: number; fatL: number; snfL: number; order: string }>();
    for (const l of t.loadings) {
      const cell = String(l.cell_key).toUpperCase();
      const key = `${cell}|${l.bmc_id}|${l.dc_number}`;
      const r = rowsMap.get(key) ?? { cell, bmc_id: String(l.bmc_id), dc: String(l.dc_number), advice: '', litres: 0, fatL: 0, snfL: 0, order: `${l.dispatch_at ?? ''}|${String(l.id ?? '').padStart(12, '0')}` };
      if (!r.advice && l.advice_no) r.advice = String(l.advice_no).trim();
      const q = n(l.quantity_litres);
      r.litres += q;
      r.fatL += q * n(l.fat_pct);
      r.snfL += q * n(l.snf_pct);
      rowsMap.set(key, r);
    }
    const sorted = [...rowsMap.values()].sort(
      (a, b) => (CELL_ORDER[a.cell] ?? 9) - (CELL_ORDER[b.cell] ?? 9) || a.order.localeCompare(b.order),
    );
    const rows = keepBmcCellsTogether(sorted);

    // Each BMC's total sent across cells, to split its acknowledgement between cells
    const bmcTotal = new Map<string, number>();
    for (const r of rows) bmcTotal.set(`${r.bmc_id}|${r.dc}`, (bmcTotal.get(`${r.bmc_id}|${r.dc}`) ?? 0) + r.litres);
    const ackBy = new Map(t.acks.map((a) => [`${a.bmc_id}|${a.dc_number}`, a]));

    const qualityBy = new Map<string, ReconQuality>();
    if (Array.isArray(t.received_quality)) {
      for (const q of t.received_quality as ReconQuality[]) qualityBy.set(String(q.cell ?? '').toUpperCase(), q);
    }

    // Ack at union per cell
    const cellAck = new Map<string, { litres: number; fatL: number; snfL: number }>();
    for (const r of rows) {
      const a = ackBy.get(`${r.bmc_id}|${r.dc}`);
      if (!a) continue;
      const share = (n(a.ack_litres) * r.litres) / (bmcTotal.get(`${r.bmc_id}|${r.dc}`) || 1);
      const c = cellAck.get(r.cell) ?? { litres: 0, fatL: 0, snfL: 0 };
      c.litres += share;
      c.fatL += share * n(a.ack_fat_pct);
      c.snfL += share * n(a.ack_snf_pct);
      cellAck.set(r.cell, c);
    }

    const lastRowOfCell = new Map<string, number>();
    rows.forEach((r, i) => lastRowOfCell.set(r.cell, i));
    // Ack to BMC is one entry per BMC: a BMC in FC and BC gets a single block (its acknowledged litres,
    // fat and SNF) on its last line, merged over the BMC's adjacent lines.
    const lastRowOfBmc = new Map<string, number>();
    rows.forEach((r, i) => lastRowOfBmc.set(`${r.bmc_id}|${r.dc}`, i));
    const mergedRows = new Set<number>();
    lastRowOfBmc.forEach((last, key) => {
      if (!ackBy.has(key)) return;
      for (let j = last - 1; j >= 0 && `${rows[j].bmc_id}|${rows[j].dc}` === key; j--) mergedRows.add(j);
    });

    const lines: ReconLine[] = rows.map((r, i) => {
      let union: ReconLine['union'] = null;
      if (lastRowOfCell.get(r.cell) === i && cellAck.has(r.cell)) {
        const c = cellAck.get(r.cell)!;
        const q = qualityBy.get(r.cell);
        union = {
          litres: Math.round(c.litres),
          fat: q && n(q.fat) > 0 ? n(q.fat) : c.litres ? c.fatL / c.litres : 0,
          snf: q && n(q.snf) > 0 ? n(q.snf) : c.litres ? c.snfL / c.litres : 0,
          temp: q && q.temp != null && q.temp !== '' ? n(q.temp) : null,
          mbrt: q?.mbrt ? String(q.mbrt).trim() : '',
        };
      }
      const key = `${r.bmc_id}|${r.dc}`;
      const a = ackBy.get(key);
      const to_bmc: ReconLine['to_bmc'] = a && lastRowOfBmc.get(key) === i
        ? { litres: Math.round(n(a.ack_litres)), fat: n(a.ack_fat_pct), snf: n(a.ack_snf_pct) }
        : null;
      return {
        cell: r.cell,
        bmc_name: nameOf(r.bmc_id),
        dc_number: r.dc,
        advice_no: r.advice,
        litres: Math.round(r.litres),
        fat: r.litres ? r.fatL / r.litres : 0,
        snf: r.litres ? r.snfL / r.litres : 0,
        union,
        to_bmc,
        to_bmc_merged: mergedRows.has(i),
      };
    });

    out.push({ trip_id: t.trip_id, trip_date: t.trip_date, vehicle_number: t.vehicle_number, dc_number: rows[0].dc, lines });
  }
  return out;
}
