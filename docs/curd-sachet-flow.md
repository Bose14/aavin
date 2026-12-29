# Curd sachet flow (Namakkal Union sheet "Curd Sachet Report FY 2026-27")

Status: **flow agreed, not built yet.** No history is loaded; the flow is tested with new entries first and old data is loaded only when the user gives it.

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
- **SG of curd milk** = 1 + (SNF − 0.2 × fat − 0.36) ÷ 250 with curd milk fat 1.5 and SNF 11.5 = **1.0434** (the sheet's 1.043). Set as unit norms (fat, SNF), not typed per entry.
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

## To build (nothing below exists yet)
1. **Products**: Curd Sachet 100 g / 120 g / 500 g (Nos, packed) and Film 100 g / 500 g / 120 g (consumable, kg) in the product list.
2. **Pack templates by weight**: today a template is in ml; a sachet is in grams, so litres = grams ÷ 1000 ÷ SG.
3. **Norms**: curd milk fat 1.5, SNF 11.5, process loss 2 %.
4. **Sachet production entry** (per size): sachets made, actual film kg, and the day's milk issued. Posts milk out, sachets in, film used to the stock ledger; shows back-calculated milk, difference, yield %, film standard and loss %.
5. **Sales and disposal** as separate entries per size (the sheet shows them together).
6. **Report**: daily / monthly / yearly in the sheet's layout, read from the ledger (no typing again).

## Things the sheet shows that the new flow must not copy
- "Actual" milk and "actual" film were not measured in Jul–Nov (milk equals the back-calculation, film is exactly standard × 1.02). The new entry takes measured values.
- 100 g film has no receipt in the sheet and a negative balance (−311 kg); the 120 g film holds 534 kg. Opening balances must be counted, not carried.
- The yearly "monthly average" divides by 12 even when only 7 months have data.
