import { formatNumber as n } from '../../../lib/format';
import type { DataColumn } from '../../../components/DataTable';

export interface Figure { qty: number; fat: number; snf: number }
export const COLUMNS = [['opening', 'Opening'], ['received', 'Received'], ['made', 'Made'], ['returned', 'Returned'], ['sales', 'Sold'], ['despatch', 'Sent to unions'], ['used', 'Used'], ['other', 'Samples / count diff.'], ['closing', 'Closing']] as const;
export type Bucket = (typeof COLUMNS)[number][0];
export interface DashRow { id: number; code: string; name: string; unit: string; kind: string; figures: Record<Bucket, Figure> }
export interface DashDay { date: string; product_id: number; stock: number; sales: number; fat: number; snf: number }
export interface Dashboard { from: string; to: string; products: DashRow[]; days: DashDay[] }

export const ts = (f: Figure) => f.fat + f.snf;
/** A product is listed when it holds stock or moved in the period. */
export const moved = (p: DashRow) => COLUMNS.some(([k]) => Math.abs(p.figures[k].qty) > 0.0005);

/** A right-aligned KG column with its total. */
export function figureColumn(key: string, header: string, rows: DashRow[], get: (p: DashRow) => number): DataColumn<DashRow> {
  return { key, header, align: 'right', render: (p) => n(get(p), 1), sortValue: get, footerCell: <strong>{n(rows.reduce((a, p) => a + get(p), 0), 1)}</strong> };
}
