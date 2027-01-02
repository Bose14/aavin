export interface Figure { qty: number; fat: number; snf: number }
export const COLUMNS = [['opening', 'Opening'], ['received', 'Received'], ['made', 'Made'], ['returned', 'Returned'], ['sales', 'Sold'], ['despatch', 'Sent to unions'], ['used', 'Used'], ['other', 'Samples / count diff.'], ['closing', 'Closing']] as const;
export type Bucket = (typeof COLUMNS)[number][0];
export interface DashRow { id: number; code: string; name: string; unit: string; kind: string; figures: Record<Bucket, Figure> }
export interface DashDay { date: string; product_id: number; stock: number; sales: number; received: number; sold_ts: number; sent_ts: number; fat: number; snf: number }
export interface Dashboard { from: string; to: string; products: DashRow[]; days: DashDay[] }

/** Butter for fat, Aavin blue for SNF; the pair passes the colour-blind check. */
export const FAT = '#c98500';
export const SNF = '#2a78d6';
export const INK = '#0b2f4d';

export const ts = (f: Figure) => f.fat + f.snf;
/** A product is listed when it holds stock or moved in the period. */
export const moved = (p: DashRow) => COLUMNS.some(([k]) => Math.abs(p.figures[k].qty) > 0.0005);
