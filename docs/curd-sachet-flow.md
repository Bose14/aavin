# Curd sachet flow (Namakkal Union sheet "Curd Sachet Report FY 2026-27")

Status: **the sachet production entry is built** (page *Curd Sachets*, `/production/curd-sachets`); sales / disposal split and the report are still to build. No history is loaded; the flow is tested with new entries first and old data is loaded only when the user gives it.

## What the sheet does (checked against the file, v4)
Daily sheets per month and a yearly summary that links each month's total row. One row per day:

1. **Opening balance** of sachets (Nos) – 100 g, 120 g, 500 g. = yesterday's closing.
2. **Production** (Nos per size) and its weight: 100 g = 0.1 kg, 120 g = 0.12 kg, 500 g = 0.5 kg per sachet.
3. **Curd milk back-calculation**: milk kg = sachet kg ÷ (1 − process loss), milk litres = milk kg ÷ SG. Process loss allowed = 2 %.
   The **actual milk issued** (litres, from the batch) is compared: difference = actual − back-calculated, yield / loss % from it.
4. **Sales / disposal** (Nos per size) and its kg.
5. **Closing balance** = opening + production − sales / disposal (per size).
6. **Film** (kg), per size: opening + receipt − actual usage = closing. Standard usage = sachets × g per sachet ÷ 1000
   (100 g sachet 1.16 g, 120 g 1.226 g, 500 g 2.38 g). Loss % = (actual − standard) ÷ actual.

## Decisions
- **SG of curd milk** = **1.043**, as the sheet has it (a unit norm, `curd_sg`). The batch formula 1 + (SNF − 0.2 × fat − 0.36) ÷ 250 with fat 1.5 and SNF 11.5 gives 1.0434; the sheet's value is kept so the figures agree with it.
- **Process loss allowed** 2 % – a unit norm.
- Sizes: **100 g, 120 g and 500 g** stay in the list. 120 g is not made now, but old data may be fed.
- **Film is three products** (100 g, 120 g, 500 g film), each with its own opening, receipt, usage and closing.
- **No history is loaded now.** Opening balances are typed with the first real entry (OPENING stock entry); history is loaded only when asked.

## Already in Aavin
- Sachet Curd Milk (milk product with preparation chart / batch: litres, fat, SNF, SG) = the "actual milk issued".
- Pack templates (`mfg_pack_templates`: milk, pack, film, crate, `film_std_kg_per_1000`). 1.16 g per sachet = 1.16 kg per 1000, so the film standards fit as they are.
- Film as a consumable (kg) in the stock ledger; Daily Consumables shows opening / received / used / balance.
- Dispatch / vehicle loading for sales; day close; unit norms (`lib/normDefs.ts`).
- The old Packing page is removed ("to be built again from the start"); `mfg_packing_runs` is kept.

## How it is built
- **Page** *Curd Sachets* (Production and Preparation menu): a list of entries and a dialog. One entry = one day: the curd milk issued (litres) and, for each size, the sachets made and the film used (KG).
- **Curd from:** the entry packs from Sachet Curd Milk or any other active curd product made by a preparation chart (for example CURD), chosen on the screen with its stock; cup curd (Toned Milk) is excluded.
- **Calculated on the screen** (`lib/curdSachet.ts`): sachet weight (0.1 / 0.12 / 0.5 kg each), milk worked back = sachet kg / (1 - loss) / SG, difference = issued - worked back, yield %, film standard = sachets x grams / 1000 and film loss % = (used - standard) / used.
- **Norms** (Unit Setup, group *Curd sachets*): SG 1.043, process loss 2 %, film grams per sachet 1.16 / 1.226 / 2.38.
- **Products**: on first use the six products are added (Curd Sachet 100 / 120 / 500 g: packed, Nos; Curd Film 100 / 120 / 500 g: consumable, Kg), on for the unit and off for the others. Sachet Curd Milk must already be a product.
- **Storage**: no new table. An entry is a row of `mfg_process_charts` with no template (`input.kind = 'sachet'`); the separation list shows only rows with a template. It is saved open and confirmed through `mfg_post_doc` (document type `process`, so the day close lock applies).
- **Posting**: Sachet Curd Milk leaves as `PACKING_MILK_OUT` (litres, with the stock's own kg, fat and SNF per litre), each size comes in as `PACKING_OUTPUT` (Nos, its weight and its share of the fat / SNF by weight), the film of each size leaves as `CONSUMABLE_USED`. The Stock page and Daily Consumables show them with no change.
- **Opening, film receipt, sales / disposal** are typed on the Stock page as for any product.

## Still to build
1. Sales and disposal as separate entry types per size (the sheet shows them together).
2. The daily / monthly / yearly report in the sheet's layout, read from the ledger.
3. Gram-based pack templates for the vehicle loading, if sachets are loaded on vehicles.

## Things the sheet shows that the new flow must not copy
- "Actual" milk and "actual" film were not measured in Jul–Nov (milk equals the back-calculation, film is exactly standard × 1.02). The new entry takes measured values.
- 100 g film has no receipt in the sheet and a negative balance (−311 kg); the 120 g film holds 534 kg. Opening balances must be counted, not carried.
- The yearly "monthly average" divides by 12 even when only 7 months have data.
