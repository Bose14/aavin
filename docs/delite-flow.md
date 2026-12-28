# Production flow (Production login) - any product

The flow is the same for every product that has a preparation template (Delite is only the first one). The **preparation chart** (product, litres, target fat/SNF, approval, issue to production, production's acknowledgement) and its **production batch** (actuals, lab test, posting) are carried out in **one dialog** with two steps, opened from Production Chain. There is no separate request step any more; requests made earlier stay in the list ("Old request (no chart)") and can still be turned into a chart. The product on a chart made from a request cannot be switched. On the Stock page the unit of an entry follows the product: counted items (Crates, Cup Boards, pouches) in Nos, weighed consumables (film) in KG only, Kg products (SMP) default to KG, milk products in Lit or KG with fat and SNF.

Skim milk and cream are made on the **Separation** screen (any time before the batches that use them): whole milk used + its fat/SNF, and the cream lots (litres, fat, SNF). Skim litres = whole milk − cream; skim kg, fat and SNF are what is left after the cream, so fat % / SNF % come from totals and nothing is lost on paper. The fat left in the skim is shown as the fat loss. Posting is one atomic `mfg_post_doc` (`separation`): whole milk out, skim and cream in. See `backend/src/lib/mfgSeparation.ts`.

Order of work: Preparation Charts → (Stock check) → Issue to production → Production Batch (actuals, lab test, post) → Packing → Dispatch → Day Close → Delite Daily Ledger.

Every stock movement carries quantity, total fat and total SNF. Fat % and SNF % are always calculated from those totals; they are never typed.

## Settings (table `mfg_settings`, one row per dairy unit)
`ok_band_pct`, `self_approve`, `approver_user_id`, `deviation_tolerance_kg`, `cmpdd_loss_norm_pct`, `allow_negative_stock`, `weighment_tolerance_kg` (blank = no check). The film standard (KG per 1000 pouches) is on the Packing screen.

## Unit Setup (`/production/unit-setup`)
Which production reports a dairy shows: Solid Balance, Milk Disposal Account, STMT, STG, TS, Total Solids Summary, Vehicle Weighment Report. **Every report is on until the dairy switches it off** (table `mfg_unit_reports`, no row = on, so a new dairy sees all). A report that is off leaves the menu and its screen and API (`/mfg/<report>`, `/vehicle-trips/report`) are refused. Registry and rules in `lib/unitConfig.ts`; admin and the production head (production login with sub-role supervisor) change it, other production users only see it. **Norms** are numbers a dairy sets for itself (table `mfg_unit_norms`; no row = the standard value). The list is `NORMS` in `lib/unitNorms.ts` and the screen is built from it, so a new norm is added there only. So far: marketing vehicles (milk per tray 12 L, full tray weight 13.872 kg, empty tray 1.5 kg, gross tolerance 10 kg, day shift ends 12). The tray litres/weights drive loading, the expected gross and the weighment report (its CRT.WT / milk quantity formulas and the DAY/NIGHT split). The STG sheet (and the TS sheet made from it) take their figures from norms too: BMC density 1.0275, the separation adjustment +8.5 fat / +3 SNF kg, the standard fat / SNF of Delite (3.5 / 8.5, +1 kg on its total), FCM (6 / 9) and STD (4.5 / 8.5), curd (4.1 / 8.1) and SMP (0.65 / 96.15); the Milk Disposal Account uses the curd kg per litre (1.03). The standard values are today's, so Namakkal's output does not change. The pure list is `lib/normDefs.ts` (report builders import this, never the database file). STMT, Solid Balance and the stock-line standards (`solids.ts`) are still to move.

## Adding a new product
Use **Products** in the Production menu (`/production/products`). The product list is **common to all dairy units**, but each unit keeps its own row (own stock, templates, requests). A product added by a unit is **on** for that unit (the unit comes from the login, never from the form) and is created **off** in every other unit, where it is listed so the unit can **Turn on** what it makes (`syncCatalog` also adds missing ones when a unit opens the page). Switched-off products without stock are hidden from Stock and the daily ledger; a milk product turned on in another unit needs that unit's own preparation template. Products are switched off, never deleted. Pick the kind: *Milk product* (made in a batch; needs a preparation template: targets, batch SG, allowance and the ingredient list with one balancing line), *Ingredient*, *Packed product* (pouches, cups; Nos) or *Consumable* (film, crates, cup boards; Nos or Kg). Kind and unit lock once stock has been posted for the product. Stock, requests and charts read these tables, so no code change is needed.
Packing still needs a row in `mfg_pack_templates` (pouch product, film, crates, pack size); there is no screen for that yet.

## Whole Milk stock comes from Milk ACK (counted on the DMR / invoice quantity)
Whole Milk in the Delite stock is not typed. From the date of its opening (the one set in Product Ledgers, or an **Opening** entry on the Stock page; 0 is allowed), `lib/mfgAckStock.ts` adds the BMC milk of each day at its **DMR / invoice quantity** (litres, kg, fat kg, SNF kg of what the BMC sent, not the acknowledged quantity), for the loads that have been acknowledged, from the same rows as the Daily Statement and the Product Ledgers' receipts column and takes out the whole milk sent to other dairies (`dairy_transfers`). It runs when the stock, the daily ledger or a batch posting needs it, and only adds the difference between the sources and what is already posted for that source day (`note` = `ACK <date>` / `TRANSFER <date>`), so posted rows are never edited. A source day that is already closed is corrected on the first open day. Without a Whole Milk opening nothing is added. The opening quantity itself is not copied between the two ledgers.

## Rules
- Posted entries are never edited; corrections are new entries. A closed day takes no new postings.
- Posting is atomic (`mfg_post_batch`, `mfg_post_doc`) and safe to repeat.
- Production postings are also copied into the older quantity-only Daily Statement and Product Ledgers.

## Product register and period statement
Two views on the **Daily Ledger** page (`/production/delite-ledger`), laid out like a dairy's product ledger and year-wise receipt and disposal statement (`lib/productRegister.ts`; `GET /mfg/product-register`, `/mfg/period-statement` and their `/xlsx`). They only read `mfg_stock_ledger`: nothing is typed for them. Receipts are listed by source and disposals by destination (a batch issue is named after the product it made); a typed opening is part of the opening stock and a physical count difference is the gain or loss, so opening + receipts - disposals + gain/loss = closing. A period is at most one year. Every dairy unit gets the columns it actually uses.

## Audit reports (`/production/audit`)
Month-by-month abstracts of a financial year (`lib/auditReports.ts`; `GET /mfg/audit` and `/xlsx`), nothing typed for them: milk receipt per BMC (Milk ACK, DMR quantity of acknowledged loads), milk to cream (confirmed separations), despatch against acknowledgement (Transfer to Other Dairy) and the period statement for the year. Skim is calculated, not measured, so no separation loss is shown. Stage-wise loss against CMPDD norms, capacity utilisation and conversion accounts are not built: the app has no data or current norms for them.

## STMT report
`/production/stmt` (`lib/stmt.ts`, figures from `lib/stmtStore.ts`) is the plant's milk and cream stock statement for one day, laid out as the STMT sheet. Every ledger movement lands on a row of the sheet, so the closing balance follows the sheet's total less disposals. Rows the app has no entry for (re-processing, to HMST, tank, shift) stay 0 or blank; physical and difference come from the Day Close count and stay blank when nothing was counted. `tests/stmt.test.mjs` checks the sheet of 01-09-2026.

## TS report
`/production/ts` (`lib/tsReport.ts`) is the plant's daily milk solid balance in the TS sheet's layout. Like the sheet, it is a summary of the STG blocks; the sales lines are worked at fixed fat and SNF with the unrounded SP.G. The curd lines stay 0 as on the sheet, so curd sold is not a disposal here. `tests/ts.test.mjs` checks the sheet of 01-09-2026. `/production/solid-balance` is the older ledger-based view of the same balance.

## STG report
`/production/stg` (`lib/stg.ts`, figures from `lib/stgStore.ts`) is the plant's STG sheet for one day: receipt and disposal of each product, worked with the sheet's own formulas. It keeps the sheet's hand-written parts on purpose: the separation adjustment (always +8.5 fat, +3 SNF kg, fixed in the formula and named on the line), +1 / -1 kg on the product totals, 1.0275 for the BMC fat and SNF %, and the Delite and STD whole milk rows taking each other's SNF. `tests/stg.test.mjs` checks the sheet of 01-09-2026. Lines the app has no entry for (butter, CBM) show as zero; water is what the batches used, with no stock.

## Vehicle trips (products out, products bought in)
Screen: **Vehicle Trips**, in the Production and Gate dashboards only (`/production/vehicles`, `/gate/vehicles`; not Admin). Same list for both teams, different buttons. Tables `mfg_vehicle_trips` / `mfg_vehicle_trip_items`, rules in `lib/vehicleTrip.ts`, steps in `lib/vehicleTripStore.ts`, API `/vehicle-trips`.
- **Dispatch** (our products go out): gate entry → **tare** (gate) → **loading** (production) → **gross** (gate) → **gate pass** (gate) → vehicle out (gate).
- **Purchase** (bought products come in): gate entry → **gross** first (gate) → **receiving** (production) → **tare** (gate) → vehicle out (gate).
- Loading posts stock **out** (`DISPATCH`), receiving posts stock **in** (`RECEIPT`), both with `doc_type = vehicle_trip`; products counted in litres are refused (milk goes through Transfer to Other Dairy). Net = gross − tare; when every item is in KG it is compared with the loaded KG using the weighment tolerance (reason needed beyond it).
- A vehicle that is already inside cannot be entered again. A trip can be cancelled only before production has posted stock. Not built yet: delivery acknowledgement at the destination and returns (sachet / marketing return).
- **Loading by trays (dispatch)**: pick a product and enter the **tray count**. Pouch products (those with a pack template) go out as trays × pouches per crate (24 × 500 ml, 60 × 200 ml); milk products (Delite Milk, FCM, STD, Sachet Curd Milk, Toned Milk) go out as trays × 12 L at the fat/SNF of what is in stock; other products by quantity. A full tray (12 L plus the tray itself) weighs 13.872 kg, as in the weighment sheet (`trayWeightKg`); the empty crates are already on the vehicle at tare.
- **Gross check (dispatch)**: expected gross = tare + loaded products (trays × 13.872 + KG items). The form shows the difference beside the gross; beyond ±10 kg (`GROSS_TOLERANCE_KG`) it turns red and an optional reason can be typed (the difference is saved in `diff_kg`; nothing is blocked). Weight fields are read-only and filled by **Get weight** where the browser can read the indicator.
- **Gate pass (dispatch)**: after the gross weighment the gate issues a gate pass (`POST /vehicle-trips/:id/gate-pass`, number from the shared `next_gate_pass_no` sequence, columns `gate_pass_no/at/by` on `mfg_vehicle_trips`; the stage stays `second_weighed`). It prints the tanker voucher (3 copies on A4) with one row per product (trays and pouches / litres). **Vehicle out is refused for a dispatch without a pass**; purchases have no pass. The pass can be printed again from the list.

## Menu and flows (Production dashboard)
- **Production Chain** (`/production/chain`): preparation chart, then production batch and adding to stock, one list and one window. On the chart, *Submit, approve and start batch* does the steps in one click and stops with a message at the first one that is not allowed (only the nominated approver can approve). The batch step ends with *Confirm and add to stock*. The old addresses `/production/requests`, `/charts` and `/batches` redirect here.
- **Packing**: its own flow (packs and adds the packed product to stock). **Separation**: its own flow. **Vehicle Trips** replaces Dispatch (`/production/dispatch` redirects there); pouches are sent by loading the packed product on a vehicle trip. Past Delite dispatch records stay in the database (`mfg_dispatches`) but have no screen.

### Vehicle Trips section
Own menu group "Marketing Vehicle Entry" in Production (and in Gate), like Plant Operations: **Vehicle Entry**, **Weighment** (tare or gross, whichever the vehicle is waiting for), **Loading / Receiving** (production only), **Vehicle Out**, **All Vehicle Trips**. Each page lists only the vehicles waiting at that step. The Production login can do the gate steps too; the Gate login has the same section without Loading / Receiving.

### Vehicle Weighment Report (Production → Vehicle Trips)
Same two sheets as the plant's `MKT_TANKER_VEHICLE` workbook, for one date, on screen and as Excel (`GET /vehicle-trips/report` and `/report/xlsx`, Production only; `lib/vehicleReport.ts`).
- **MKT SHEETS** (sachet milk): dispatch vehicle trips weighed out that day (gross time), split into DAY (6 AM–12 noon) and NIGHT. Route = the trip's "going to" (a drop-down of routes used before at entry; a new one is typed in and joins the list); crates entered at the loading step; TKT NO = the trip id (VT-…, unique, searchable in Vehicle Trips; no separate slip number any more); name & sign = the user who did the second weighment. Formulas as in the sheet: crate wt = crates × 1.5, nett = load − empty, milk qty = crates × 13.872, diff = nett − milk qty.
- **TANKER**: raw milk tankers whose gate gross weighment was that day (existing tanker flow): time, tanker, REC, BMC/CC, invoice (DC) no and quantity, load / empty / nett weight, name & sign. The tanker flow has no ticket number, so that column is blank.
- A marketing vehicle can be loaded with crates only (no products, so no stock movement), or with products and crates.

### Vehicle forms
The entry form (Marketing Vehicle Entry; dispatch and purchase vehicles both use it) and the tare / gross weighment form use the same rows as the tanker gate forms: label on the left, then Vehicle No, Going to / Received From, Ticket No, (second weighment: loaded weight, first weight), Weight Date, Time (HHMM, 12 hour, AM/PM), Weight, Net Weight. The date and time are the weighbridge slip's (Indian time, not in the future, the second not before the first); left out they default to now (`weighedAt` in `lib/vehicleTripStore.ts`).

When the basis changed from the acknowledged to the invoice quantity, the next sync posted the difference per day as new rows (a day that was already closed is corrected on the first open day).

## Solid Balance report and typed disposals
`/production/solid-balance` (`lib/solidBalance.ts`) is the plant's TS sheet for one day, built from `mfg_stock_ledger`: opening stock and receipts against despatch, sachet filling, other disposals and closing stock. Separation, batches and physical adjustments are not lines; they show in the loss or gain. Despatches and returns are typed on the Stock page (`lib/stockEntryTypes.ts`). Only whole milk transfers to other dairies reach this ledger by themselves, so skim sent out must be typed there. Packing is counted by 12 L tray: 24 packets of 500 ml, 60 of 200 ml.

## Total Solids Summary
`/production/solids` (`lib/solids.ts`, figures from `lib/solidsStore.ts`) is the union's total solids sheet for a day or the month up to that day. Closing stock (quantity, fat, SNF per line, Whole Milk - 2 as its own silo) is typed on the page and kept in `solids_closing`; it is the next day's opening. Without it no gain or loss is shown, and the opening falls back to the stock ledger. Sales are the milk filled into pouches; batch inputs to curd are the curd lines. Totals are matched by line name, so a month keeps each destination apart. Direct BMC despatches are not plant stock and are left out. Typed values outside the line's fat/SNF range are refused.

## Milk Disposal Account (`/production/milk-rec`)

The plant's daily MILK-REC-DIS sheet, laid out cell for cell (`backend/src/lib/milkRec.ts`; figures gathered by `milkRecStore.ts`; `GET /mfg/milk-rec` and `/xlsx`). Nothing new is typed for it:

- Tanker receipts, BMCs-to-other-union tankers and DMR quantity: Milk ACK. Tanker despatch: Transfer to Other Dairy. BMC closing balance: BMC Receipts.
- Sales by shift: marketing vehicle loads and pouch despatches (entered before noon IST = morning). One crate = 12 L.
- Stock, curd, butter, SMP and separation: the stock ledger. The silo column is the day-close count, else the book balance; gain / loss is shown only against a count.
- O/B-SILO is the silo tank's opening stock. LKY (milk leaked at sachet filling and pumped back) is typed on the Stock page as "Leaky milk return (LKY)"; enter the packing run's milk as the whole quantity taken, so the return is not counted twice.
- Typed on the report page (table `milk_rec_entries`): tank-wise silo stock, waiting tankers, curd 100g / 500g pouches, "BMCs to ND/SNR-RCM".

## STG sheet, format of 01-05-2026

`backend/src/lib/stg.ts` follows the newer sheet: only the Delite total has +1 kg, the curd closing balance 4.1 / 8.1, SMP SNF 96.15, a Churning line on cream (cream used by butter batches) and blocks for WMP, butter and butter oil. Wrong cell links of the sheet are not copied, and the skim closing balance keeps the day's average fat / SNF instead of the sheet's fixed 0.05 / 8. The TS report is worked from these figures.

## Process Entry (`/production/process`)
One form for every process that has no screen of its own (churning, ghee, powder, khoa, paneer, ice cream, tin filling). The dairy adds its processes under Setup.
- Saved by `mfg_post_conversion` as `CONVERSION_OUT` / `CONVERSION_IN` ledger rows (consumables: `CONSUMABLE_USED`); cancel posts the reverse rows. Closed days are refused.
- Whole/skim milk, cream and curd can be used; the milks, cream and curd are not outputs here (Preparation / Separation make them).
- STG shows them as PROCESS USE / PROCESS OUTPUT, Statement as conversion / receipts, the Disposal Account under "Products - KHOA & OTHERS", the Product Ledger under the process name.
- Audit Reports adds process loss against the dairy's own norm, capacity use, and other unions' stock (`mfg_party_entries`, a separate account that never touches the plant stock).

## Daily registers (`/production/registers/:kind`)
Consumables used and curd crate account with the vehicle penalty (typed amount). One page and one table (`mfg_register_entries`); fields are defined in `backend/src/lib/registers.ts`. They are records only and never move stock. A wrong line is cancelled, not edited.

## Stock statement and product statement sections
`/production/stock-statement/:part` (bulk milk sale, sachet sale, conversion, conversion receipt, combined) and `/production/product-statement/:section` (curd, cup curd, khoa, butter and their packing material) are views of what is already recorded. Conversion Receipt is the one entry: a stock `RECEIPT` with `doc_type = conversion_receipt`, cancelled by a reversing row. Products are matched to a section by name (`PRODUCT_SECTIONS`).

## DMR loss reports and dates
The BMC DMR loss statement, its Excel and the DMR sheet file each tanker under its **dispatch date** (the same basis as Milk ACK and BMC Loss) and include direct-dispatch tankers.

The BMC DMR loss statement follows the dairy's own sheet (`backend/src/lib/bmcDmr.ts`):
- DMR litres = BMC Receipts, every AM and PM of the chosen dates.
- Tankers dispatched from the From date to the day **after** the To date (the last evening's milk leaves next morning).
- DMR fat / SNF = DMR litres at the tankers' average DC fat / SNF.
- Difference = (acknowledged - DC) of those tankers as a rate on the DMR litres; acknowledged = DMR + difference, at the acknowledged fat / SNF.
- Norms = 30 kg per tanker + 0.032% of DMR litres. Excess / short = difference + norms.

## BMC Profit & Loss
BMCs → BMC Profit & Loss (`backend/src/lib/bmcProfitLoss.ts`) compares each BMC's invoice qty, fat and SNF with the acknowledgement for a custom period (dispatch date, direct dispatch included, CCs left out). Only acknowledged invoices are compared; the result is PROFIT or LOSS on kg fat + kg SNF (acknowledged − invoice), without tanker norms.
