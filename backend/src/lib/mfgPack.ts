import { num, r3 } from './common';

export interface PackInput {
  milk_l: number; pack_ml: number; packed: number; burst: number; spilled_l: number; film_kg: number; crates_used: number;
  pouches_per_crate: number; film_std_per_1000: number | null;
}
export interface PackCalc {
  pack_l: number; expected_pouches: number; unaccounted_l: number; film_std_kg: number | null; film_diff_kg: number | null; crates_std: number; crates_diff: number;
}
/** Packing maths. Standards are optional: a blank film standard simply gives no film comparison. */
export function packCalc(i: PackInput): PackCalc {
  const packL = i.pack_ml / 1000;
  const total = i.packed + i.burst;
  const filmStd = i.film_std_per_1000 == null ? null : r3((total / 1000) * i.film_std_per_1000);
  const cratesStd = i.pouches_per_crate > 0 ? Math.ceil(i.packed / i.pouches_per_crate) : 0;
  return {
    pack_l: packL,
    expected_pouches: packL > 0 ? Math.floor(i.milk_l / packL) : 0,
    unaccounted_l: r3(i.milk_l - total * packL - i.spilled_l),
    film_std_kg: filmStd,
    film_diff_kg: filmStd == null ? null : r3(i.film_kg - filmStd),
    crates_std: cratesStd,
    crates_diff: i.crates_used - cratesStd,
  };
}

export interface StockAvg { qty_kg: number; qty_l: number; qty_nos: number; kg_fat: number; kg_snf: number }
export interface Row { product_id: number; movement_type: string; qty_kg: number; kg_fat: number; kg_snf: number; qty_l: number | null; qty_nos: number; note?: string }

/** Ledger rows for a packing run. Milk leaves at the stock's own average kg, fat and SNF per litre; packed pouches carry their share. */
export function packingRows(runNo: string, i: PackInput, ids: { milk: number; pack: number; film: number | null; crate: number | null }, milk: StockAvg): { rows: Row[]; milk_kg: number } {
  if (!(milk.qty_l > 0)) throw new Error('There is no stock of the milk to pack.');
  const share = i.milk_l / milk.qty_l;
  const milkKg = milk.qty_kg * share; const fat = milk.kg_fat * share; const snf = milk.kg_snf * share;
  const packedL = (i.packed * i.pack_ml) / 1000;
  const f = i.milk_l > 0 ? packedL / i.milk_l : 0;
  const rows: Row[] = [
    { product_id: ids.milk, movement_type: 'PACKING_MILK_OUT', qty_kg: -r3(milkKg), kg_fat: -r3(fat), kg_snf: -r3(snf), qty_l: -r3(i.milk_l), qty_nos: 0, note: runNo },
    { product_id: ids.pack, movement_type: 'PACKING_OUTPUT', qty_kg: r3(milkKg * f), kg_fat: r3(fat * f), kg_snf: r3(snf * f), qty_l: r3(packedL), qty_nos: i.packed, note: runNo },
  ];
  if (ids.film && i.film_kg > 0) rows.push({ product_id: ids.film, movement_type: 'CONSUMABLE_USED', qty_kg: -r3(i.film_kg), kg_fat: 0, kg_snf: 0, qty_l: null, qty_nos: 0, note: runNo });
  if (ids.crate && i.crates_used > 0) rows.push({ product_id: ids.crate, movement_type: 'CONSUMABLE_USED', qty_kg: 0, kg_fat: 0, kg_snf: 0, qty_l: null, qty_nos: -i.crates_used, note: runNo });
  return { rows, milk_kg: r3(milkKg) };
}

/**
 * Pouches loaded on a marketing vehicle are packed milk: the milk of the pouches (litres = pouches x pack size) leaves the milk stock, the pouches are made and
 * go out on the vehicle in one step. The made pouches are the "packets made" figure; the pouch stock itself does not change.
 */
export function vehiclePackRows(tripNo: string, i: { pack_product_id: number; milk_product_id: number; pack_ml: number; pouches: number; pouches_per_crate: number }, milk: StockAvg): Row[] {
  const milkL = r3((i.pouches * i.pack_ml) / 1000);
  const made = packingRows(tripNo, { milk_l: milkL, pack_ml: i.pack_ml, packed: i.pouches, burst: 0, spilled_l: 0, film_kg: 0, crates_used: 0, pouches_per_crate: i.pouches_per_crate, film_std_per_1000: null },
    { milk: i.milk_product_id, pack: i.pack_product_id, film: null, crate: null }, milk).rows;
  const out = made[1];
  return [...made, { product_id: i.pack_product_id, movement_type: 'DISPATCH', qty_kg: -out.qty_kg, kg_fat: -out.kg_fat, kg_snf: -out.kg_snf, qty_l: out.qty_l == null ? null : -out.qty_l, qty_nos: -i.pouches, note: tripNo }];
}

export interface DispatchCalc { expected_kg: number; net_kg: number | null; diff_kg: number | null; beyond: boolean }
/** Weighment: net = gross - tare, compared with the expected weight of the pouches. A blank tolerance never raises a flag. */
export function dispatchCalc(pouches: number, packL: number, kgPerPouch: number | null, gross: number | null, tare: number | null, tolerance: number | null): DispatchCalc {
  const expected = r3(pouches * (kgPerPouch ?? packL * 1.03));
  const net = gross != null && tare != null ? r3(gross - tare) : null;
  const diff = net == null ? null : r3(net - expected);
  return { expected_kg: expected, net_kg: net, diff_kg: diff, beyond: diff != null && tolerance != null && Math.abs(diff) > tolerance };
}

export function dispatchRows(no: string, packId: number, pouches: number, pack: StockAvg): Row[] {
  if (!(pack.qty_nos > 0)) throw new Error('There are no packed pouches in stock.');
  const s = pouches / pack.qty_nos;
  return [{ product_id: packId, movement_type: 'DISPATCH', qty_kg: -r3(pack.qty_kg * s), kg_fat: -r3(pack.kg_fat * s), kg_snf: -r3(pack.kg_snf * s), qty_l: -r3(pack.qty_l * s), qty_nos: -pouches, note: no }];
}
export { num };
