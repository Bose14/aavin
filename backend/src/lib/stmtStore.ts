/** Gathers the day's STMT figures from the Delite stock ledger, the day close counts and the production batches. */
import { supabase } from '../supabase';
import { getClose, getDaily } from './mfgCloseStore';
import { countedQty, type DailyRow, type Qty } from './mfgClose';
import { isCurdMilk } from './curdSachet';
import { STMT_COLUMNS, STMT_TITLE, buildStmt, type StmtMove } from './stmt';

type Product = DailyRow & { id: number; code: string; name: string; kind: string | null; unit: string };
interface Issue { product_id: number; doc_id: number; qty_kg: number; qty_l: number | null }

const pct = (part: number, kg: number) => (kg ? Math.round((part / kg) * 10000) / 100 : 0);

export async function getStmt(unit: string, date: string) {
  const [daily, close] = await Promise.all([getDaily(unit, date), getClose(unit, date)]);
  const products = daily.products as unknown as Product[];
  const byId = new Map(products.map((p) => [p.id, p]));

  // every curd the dairy prepares for sachets (for example "CURD") is in the CURD MILK column, in litres
  const curds = new Set(products.filter(isCurdMilk).map((p) => p.id));
  const codeOfProduct = (p: Product) => (curds.has(p.id) ? 'SACHET_CURD' : p.code);
  const qtyOf = (p: Product, q: Qty) => countedQty(curds.has(p.id) ? 'L' : p.unit, q);

  const opening: Record<string, number> = {};
  const moves: StmtMove[] = [];
  for (const p of products) {
    const code = codeOfProduct(p);
    opening[code] = (opening[code] ?? 0) + qtyOf(p, p.opening);
    for (const [type, q] of Object.entries(p.moves)) if (type !== 'ISSUE_TO_PRODUCTION') moves.push({ code, type, qty: qtyOf(p, q) });
  }

  // issues are read one by one: each goes to the row of the product its batch made
  const { data: issued, error } = await supabase.from('mfg_stock_ledger').select('product_id, doc_id, qty_kg, qty_l')
    .eq('dairy_unit_id', unit).eq('entry_date', date).eq('movement_type', 'ISSUE_TO_PRODUCTION');
  if (error) throw new Error(error.message);
  const issues = (issued ?? []) as unknown as Issue[];
  const batchIds = [...new Set(issues.map((r) => Number(r.doc_id)))];
  const { data: batches, error: be } = await supabase.from('production_batches').select('id, product_id').eq('dairy_unit_id', unit).in('id', batchIds);
  if (be) throw new Error(be.message);
  const made = new Map((batches ?? []).map((b) => [Number(b.id), (byId.has(Number(b.product_id)) ? codeOfProduct(byId.get(Number(b.product_id))!) : '')]));
  for (const r of issues) {
    const p = byId.get(Number(r.product_id));
    if (p) moves.push({ code: codeOfProduct(p), type: 'ISSUE_TO_PRODUCTION', made: made.get(Number(r.doc_id)), qty: qtyOf(p, { kg: Number(r.qty_kg), l: Number(r.qty_l ?? 0), fat: 0, snf: 0, nos: 0 }) });
  }

  // water is not stocked: what the batches used is shown as received and used the same day
  const { data: water, error: we } = await supabase.from('production_products').select('id').eq('dairy_unit_id', unit).eq('code', 'WATER').maybeSingle();
  if (we) throw new Error(we.message);
  if (water && batchIds.length) {
    const { data: lines, error: le } = await supabase.from('production_batch_lines').select('batch_id, actual_l')
      .eq('product_id', water.id).in('batch_id', batchIds);
    if (le) throw new Error(le.message);
    for (const l of lines ?? []) {
      const qty = Number(l.actual_l ?? 0);
      moves.push({ code: 'WATER', type: 'WATER_USED', qty }, { code: 'WATER', type: 'ISSUE_TO_PRODUCTION', made: made.get(Number(l.batch_id)), qty: -qty });
    }
  }

  const physical: Record<string, number> = {};
  for (const l of close.lines) {
    const p = byId.get(l.product_id);
    // a count of a curd kept in KG cannot be added to litres, so only litre counts reach the column
    if (p && l.physical_qty !== null && (!curds.has(p.id) || p.unit.toLowerCase() === 'l')) physical[codeOfProduct(p)] = (physical[codeOfProduct(p)] ?? 0) + l.physical_qty;
  }

  const sum = (code: string, type: string): Qty => products.find((p) => p.code === code)?.moves[type] ?? { kg: 0, fat: 0, snf: 0, l: 0, nos: 0 };
  const milk = sum('WHOLE_MILK', 'SEPARATION_MILK_OUT');
  const cream = sum('CREAM', 'SEPARATION_OUTPUT');
  const skim = sum('SKIM_MILK', 'SEPARATION_OUTPUT');

  return {
    date, closed: daily.closed, title: STMT_TITLE, columns: STMT_COLUMNS.map((c) => c.label), // the screen takes its headings from here, so they always line up with the values
    ...buildStmt({
      opening, moves, physical,
      sep: {
        milk_l: Math.abs(milk.l), fat: pct(milk.fat, milk.kg), snf: pct(milk.snf, milk.kg),
        cream_l: cream.l, cream_fat: pct(cream.fat, cream.kg), cream_snf: pct(cream.snf, cream.kg),
        skim_fat: pct(skim.fat, skim.kg), skim_snf: pct(skim.snf, skim.kg),
      },
    }),
  };
}
