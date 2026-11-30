/**
 * Admin daily-milk import. The template has one line per BMC with the morning (AM) and evening (PM)
 * milk side by side; the older one-line-per-shift layout is still accepted. Both are turned into one
 * row per BMC, date and shift, remembering the sheet row so errors point at the right line.
 */
export type BulkRow = Record<string, unknown> & { __row: number };

export const TEMPLATE_HEADERS = [
  'BMC Code', 'BMC Name', 'Date',
  'AM Qty (L)', 'AM Fat %', 'AM SNF %', 'AM Rejection (L)',
  'PM Qty (L)', 'PM Fat %', 'PM SNF %', 'PM Rejection (L)',
  'Rejection Reason',
] as const;

const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === '';

export function expandBulkRows(rows: Array<Record<string, unknown>>): BulkRow[] {
  const out: BulkRow[] = [];
  rows.forEach((r, i) => {
    const rowNum = i + 2; // sheet row (the header is row 1)
    const wide = 'AM Qty (L)' in r || 'PM Qty (L)' in r;
    if (!wide) {
      out.push({ ...r, __row: rowNum });
      return;
    }
    for (const shift of ['AM', 'PM'] as const) {
      if (blank(r[`${shift} Qty (L)`])) continue; // nothing collected in this shift
      out.push({
        'BMC Code': r['BMC Code'],
        Date: r['Date'],
        Shift: shift,
        'Fat %': r[`${shift} Fat %`],
        'SNF %': r[`${shift} SNF %`],
        'Quantity (L)': r[`${shift} Qty (L)`],
        'Rejection (L)': r[`${shift} Rejection (L)`],
        'Rejection Reason': r['Rejection Reason'],
        __row: rowNum,
      });
    }
  });
  return out;
}
