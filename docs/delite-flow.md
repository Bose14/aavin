# Production flow (Production login) - any product

The flow is the same for every product that has a preparation template (Delite is only the first one). The **preparation chart** (product, litres, target fat/SNF, approval, issue to production, production's acknowledgement) and its **production batch** (actuals, lab test, posting) are carried out in **one dialog** with two steps, opened from Production Chain. There is no separate request step any more; requests made earlier stay in the list ("Old request (no chart)") and can still be turned into a chart. The product on a chart made from a request cannot be switched. On the Stock page the unit of an entry follows the product: counted items (Crates, Cup Boards, pouches) in Nos, weighed consumables (film) in KG only, Kg products (SMP) default to KG, milk products in Lit or KG with fat and SNF.

**Separation is now a process chart** (`lib/processChart.ts`, `lib/processChartStore.ts`, screen `MfgSeparation.tsx` + `components/ProcessChartEditor.tsx`): one product is split into others by a **template set on the product** (Products > product > Separation template; tables `mfg_process_templates` (the products obtained are in its `outputs` json), `mfg_process_charts`). Whole Milk starts with Skim Milk (what is left) + Cream (typed, SNF by the cream formula); any other product can get its own (Cream into Butter + Butter Milk, ...). On the chart you pick the product, its template loads, you type the quantity / fat / SNF used and of each product obtained; the "what is left" product is calculated (kg, fat kg, SNF kg = used less obtained, so it balances), or its fat/SNF are typed when measured, then the difference is the loss and the chart says Adjust beyond the norm `process_loss_tolerance_pct`. Adding to stock is `mfg_post_doc` type `process` (table `mfg_process_charts`). A **Whole Milk** chart posts with the movement types the STG/STMT sheets read (`SEPARATION_MILK_OUT` / `SEPARATION_OUTPUT`) and counts in the SEPARATION ACT sheet and the audit abstract; any other process posts `PROCESS_ISSUE` / `PROCESS_OUTPUT`. A product can be obtained in several lots (Cream 1, 2, 3: the line is their total). The separations entered before this screen (table `mfg_separations`) were copied into `mfg_process_charts` and the old table dropped (migrations `20261229000500` / `20261229000600`); their stock rows were not touched.

Order of work: Preparation Charts → (Stock check) → Issue to production → Production Batch (actuals, lab test, post) → Dispatch → Day Close → Delite Daily Ledger.

**Stocks** (`/production/stocks`) is one page for one date: Dashboard, Current stock (opening, in, out, closing, ledger per product), Add opening / entry, and Close the day. The old `/production/stock` and `/production/day-close` addresses open it.

Every stock movement carries quantity, total fat and total SNF. Fat % and SNF % are always calculated from those totals; they are never typed.

## Settings (table `mfg_settings`, one row per dairy unit)
`ok_band_pct`, `self_approve`, `approver_user_id`, `deviation_tolerance_kg`, `cmpdd_loss_norm_pct`, `allow_negative_stock`, `weighment_tolerance_kg` (blank = no check).

## Unit Setup (`/production/unit-setup`)
Which production reports a dairy shows: STMT, STG, TS, Vehicle Weighment Report. **Every report is on until the dairy switches it off** (table `mfg_unit_reports`, no row = on, so a new dairy sees all). A report that is off leaves the menu and its screen and API (`/mfg/<report>`, `/vehicle-trips/report`) are refused. Registry and rules in `lib/unitConfig.ts`; admin and every production login (any sub-role) change it; other roles do not. **Norms** are numbers a dairy sets for itself (table `mfg_unit_norms`; no row = the standard value). The list is `NORMS` in `lib/unitNorms.ts` and the screen is built from it, so a new norm is added there only. So far: marketing vehicles (milk per tray 12 L, full tray weight 13.872 kg, empty tray 1.5 kg, gross tolerance 10 kg, day shift ends 12). The tray litres/weights drive loading, the expected gross and the weighment report (its CRT.WT / milk quantity formulas and the DAY/NIGHT split). The STG sheet (and the TS sheet made from it) take their figures from norms too: BMC density 1.0275, the separation adjustment +8.5 fat / +3 SNF kg, the standard fat / SNF of Delite (3.5 / 8.5, +1 kg on its total), FCM (6 / 9) and STD (4.5 / 8.5), curd (4.1 / 8.1) and SMP (0.65 / 96.15). The standard values are today's, so Namakkal's output does not change. The pure list is `lib/normDefs.ts` (report builders import this, never the database file). STMT is still to move.

## Adding a new product
Use **Products** in the Production menu (`/production/products`). The product list is **common to all dairy units**, but each unit keeps its own row (own stock, templates, requests). A product added by a unit is **on** for that unit (the unit comes from the login, never from the form) and is created **off** in every other unit, where it is listed so the unit can **Turn on** what it makes (`syncCatalog` also adds missing ones when a unit opens the page). Switched-off products without stock are hidden from Stock and the daily ledger; a milk product turned on in another unit needs that unit's own preparation template. Products are switched off, never deleted. Pick the kind: *Milk product* (made in a batch; needs a preparation template: targets, batch SG, allowance and the ingredient list with one balancing line), *Ingredient*, *Packed product* (pouches, cups; Nos) or *Consumable* (film, crates, cup boards; Nos or Kg). Kind and unit lock once stock has been posted for the product. Stock, requests and charts read these tables, so no code change is needed.
The Packing page was removed, to be built again from the start; its tables (`mfg_packing_runs`, `mfg_pack_templates`) are kept. Pack sizes in `mfg_pack_templates` are still read by the vehicle loading.

## Whole Milk stock comes from Milk ACK (counted on the DMR / invoice quantity)
Whole Milk in the Delite stock is not typed and needs no opening. From the dairy's first tanker in the app (Milk ACK history imported from sheets is not counted; an opening set in Product Ledgers, or an older Opening entry, moves the start to its date), `lib/mfgAckStock.ts` adds the BMC milk of each day at its **DMR / invoice quantity** (litres, kg, fat kg, SNF kg of what the BMC sent, not the acknowledged quantity), for the loads that have been acknowledged, from the same rows as the Daily Statement and the Product Ledgers' receipts column and takes out the whole milk sent to other dairies (`dairy_transfers`). It runs when the stock, the daily ledger or a batch posting needs it, and only adds the difference between the sources and what is already posted for that source day (`note` = `ACK <date>` / `TRANSFER <date>`), so posted rows are never edited. A source day that is already closed is corrected on the first open day. Until the dairy has a tanker (or an opening) nothing is added. A new Whole Milk **Opening** entry is refused on the Stock page; a count difference is an Adjustment. The opening quantity itself is not copied between the two ledgers.

## Rules
- Posted entries are never edited; corrections are new entries. A closed day takes no new postings.
- Posting is atomic (`mfg_post_batch`, `mfg_post_doc`) and safe to repeat.
- Production postings are also copied into the older quantity-only Daily Statement and Product Ledgers.

## Product register and period statement
The product register is the **Product Ledgers** page (`/production/ledger`), read only; entries are typed and cancelled on **Stocks**; the period statement is a view on the **Ledger** page (`/production/delite-ledger`). They are laid out like a dairy's product ledger and year-wise receipt and disposal statement (`lib/productRegister.ts`; `GET /mfg/product-register`, `/mfg/period-statement` and their `/xlsx`). Both read `mfg_stock_ledger`. Receipts are listed by source and disposals by destination (a batch issue is named after the product it made); a typed opening is part of the opening stock and a physical count difference is the gain or loss, so opening + receipts - disposals + gain/loss = closing. A period is at most one year. Every dairy unit gets the columns it actually uses.

## Audit reports (`/production/audit`)
Month-by-month abstracts of a financial year (`lib/auditReports.ts`; `GET /mfg/audit` and `/xlsx`), nothing typed for them: milk receipt per BMC (Milk ACK, DMR quantity of acknowledged loads), BMC-wise receipt and loss (sent against acknowledged with loss %, audit formats 8 and 9), milk to cream (confirmed separations), despatch against acknowledgement (Transfer to Other Dairy) and the period statement for the year. Skim is calculated, not measured, so no separation loss is shown. Stage-wise loss against CMPDD norms, capacity utilisation and conversion accounts are not built: the app has no data or current norms for them.

## STMT report
`/production/stmt` (`lib/stmt.ts`, figures from `lib/stmtStore.ts`) is the plant's milk and cream stock statement for one day, laid out as the STMT sheet. Every ledger movement lands on a row of the sheet, so the closing balance follows the sheet's total less disposals. Rows the app has no entry for (re-processing, to HMST, tank, shift) stay 0 or blank; physical and difference come from the Day Close count and stay blank when nothing was counted. `tests/stmt.test.mjs` checks the sheet of 01-09-2026.

## TS report
`/production/ts` (`lib/tsReport.ts`) is the plant's daily milk solid balance in the TS sheet's layout. Like the sheet, it is a summary of the STG blocks; the sales lines are worked at fixed fat and SNF with the unrounded SP.G. The curd lines stay 0 as on the sheet, so curd sold is not a disposal here. `tests/ts.test.mjs` checks the sheet of 01-09-2026.

## STG report
`/production/stg` (`lib/stg.ts`, figures from `lib/stgStore.ts`) is the plant's STG sheet for one day: receipt and disposal of each product, worked with the sheet's own formulas. It keeps the sheet's hand-written parts on purpose: the separation adjustment (always +8.5 fat, +3 SNF kg, fixed in the formula and named on the line), +1 / -1 kg on the product totals, 1.0275 for the BMC fat and SNF %, and the Delite and STD whole milk rows taking each other's SNF. `tests/stg.test.mjs` checks the sheet of 01-09-2026. Lines the app has no entry for (butter, CBM) show as zero; water is what the batches used, with no stock.

## Vehicle trips (products out, products bought in)
Screen: **Vehicle Trips**, in the Production and Gate dashboards only (`/production/vehicles`, `/gate/vehicles`; not Admin). Same list for both teams, different buttons. Tables `mfg_vehicle_trips` / `mfg_vehicle_trip_items`, rules in `lib/vehicleTrip.ts`, steps in `lib/vehicleTripStore.ts`, API `/vehicle-trips`.
- **Dispatch** (our products go out): gate entry → **tare** (gate) → **loading** (production) → **gross** (gate) → **gate pass** (gate) → vehicle out (gate).
- **Purchase** (bought products come in): gate entry → **gross** first (gate) → **receiving** (production) → **tare** (gate) → **gate pass** (gate) → vehicle out (gate).
- Loading posts stock **out** (`DISPATCH`), receiving posts stock **in** (`RECEIPT`), both with `doc_type = vehicle_trip`; products counted in litres are refused (milk goes through Transfer to Other Dairy). Net = gross − tare; when every item is in KG it is compared with the loaded KG using the weighment tolerance (reason needed beyond it).
- A vehicle that is already inside cannot be entered again. A trip can be cancelled only before production has posted stock. Not built yet: delivery acknowledgement at the destination and returns (sachet / marketing return).
- **Loading by trays (dispatch)**: pick a product and enter the **tray count**. Pouch products (those with a pack template) go out as trays × pouches per crate (24 × 500 ml, 60 × 200 ml); milk products (Delite Milk, FCM, STD, Sachet Curd Milk, Toned Milk) go out as trays × 12 L at the fat/SNF of what is in stock; other products by quantity. A full tray (12 L plus the tray itself) weighs 13.872 kg, as in the weighment sheet (`trayWeightKg`); the empty crates are already on the vehicle at tare.
- **Gross check (dispatch)**: expected gross = tare + loaded products (trays × 13.872 + KG items). The form shows the difference beside the gross; beyond ±10 kg (`GROSS_TOLERANCE_KG`) it turns red and an optional reason can be typed (the difference is saved in `diff_kg`; nothing is blocked). Weight fields are read-only and filled by **Get weight** where the browser can read the indicator.
- **Gate pass (dispatch and purchase)**: after the second weighment the gate issues a gate pass (`POST /vehicle-trips/:id/gate-pass`, number from the shared `next_gate_pass_no` sequence, columns `gate_pass_no/at/by` on `mfg_vehicle_trips`; the stage stays `second_weighed`). It prints the tanker voucher (3 copies on A4) with one row per product (trays and pouches / litres). **Vehicle out is refused without a pass.** The pass can be printed again from the list. A purchase vehicle leaves empty, so its pass lists an empty vehicle with what it unloaded; a purchase that went out before this can still be given its pass.

## Menu and flows (Production dashboard)
- **Production Chain** (`/production/chain`): preparation chart, then production batch and adding to stock, one list and one window. On the chart, *Submit, approve and start batch* does the steps in one click and stops with a message at the first one that is not allowed (only the nominated approver can approve). The batch step ends with *Confirm and add to stock*. The old addresses `/production/requests`, `/charts` and `/batches` redirect here.
>>>>>>> origin/main

### Vehicle Trips section
Own menu group "Marketing Vehicle Entry" in Production (and in Gate), like Plant Operations: **Vehicle Entry**, **Weighment** (tare or gross, whichever the vehicle is waiting for), **Loading / Receiving**, **Vehicle Out**, **All Vehicle Trips**. Each page lists only the vehicles waiting at that step. The Gate and Production logins both have every step (Production also has the Vehicle Weighment Report).

### Vehicle Weighment Report (Production → Vehicle Trips)
Same two sheets as the plant's `MKT_TANKER_VEHICLE` workbook, for one date, on screen and as Excel (`GET /vehicle-trips/report` and `/report/xlsx`, Production only; `lib/vehicleReport.ts`).
- **MKT SHEETS** (sachet milk): dispatch vehicle trips weighed out that day (gross time), split into DAY (6 AM–12 noon) and NIGHT. Route = the trip's "going to" (a drop-down of routes used before at entry; a new one is typed in and joins the list); crates entered at the loading step; TKT NO = the trip id (VT-…, unique, searchable in Vehicle Trips; no separate slip number any more); name & sign = the user who did the second weighment. Formulas as in the sheet: crate wt = crates × 1.5, nett = load − empty, milk qty = crates × 13.872, diff = nett − milk qty.
- **TANKER**: raw milk tankers whose gate gross weighment was that day (existing tanker flow): time, tanker, REC, BMC/CC, invoice (DC) no and quantity, load / empty / nett weight, name & sign. The tanker flow has no ticket number, so that column is blank.
- A marketing vehicle can be loaded with crates only (no products, so no stock movement), or with products and crates.

### Vehicle forms
The entry form (Marketing Vehicle Entry; dispatch and purchase vehicles both use it) and the tare / gross weighment form use the same rows as the tanker gate forms: label on the left, then Vehicle No, Going to / Received From, Ticket No, (second weighment: loaded weight, first weight), Weight Date, Time (HHMM, 12 hour, AM/PM), Weight, Net Weight. The date and time are the weighbridge slip's (Indian time, not in the future, the second not before the first); left out they default to now (`weighedAt` in `lib/vehicleTripStore.ts`).

When the basis changed from the acknowledged to the invoice quantity, the next sync posted the difference per day as new rows (a day that was already closed is corrected on the first open day).

## Typed disposals
Despatches and returns are typed on the Stock page (`lib/stockEntryTypes.ts`). Only whole milk transfers to other dairies reach the stock ledger by themselves, so skim sent out must be typed there. Packing is counted by 12 L tray: 24 packets of 500 ml, 60 of 200 ml.

The Total Solids Summary and Solid Balance reports were removed (TS Report is the daily balance). The `solids_closing` table and its rows are kept.

## STG sheet, format of 01-05-2026

`backend/src/lib/stg.ts` follows the newer sheet: only the Delite total has +1 kg, the curd closing balance 4.1 / 8.1, SMP SNF 96.15, a Churning line on cream (cream used by butter batches) and blocks for WMP, butter and butter oil. Wrong cell links of the sheet are not copied, and the skim closing balance keeps the day's average fat / SNF instead of the sheet's fixed 0.05 / 8. The TS report is worked from these figures.

## Capacity use and other unions' stock
- Plant capacity per day is set on the product (**Products**, admin or production); Audit Reports shows capacity use.
- Stock of another union kept here is entered on the **Stocks** page (Add opening / entry → Whose stock: Another union); Close the day shows its closing and Audit Reports its account (`mfg_party_entries`, separate from the plant stock). Entries on closed days are refused.
- The former Process Entry screen was removed; its tables (`mfg_process_types`, `mfg_conversions`) and the `mfg_post_conversion` function are unused and empty.

**Edit and history:** on All Vehicle Trips and Vehicle Entry a done step can be corrected (entry, weighment, loading, out time; API `PUT /vehicle-trips/:id/{entry,weights,loading,out}`, weights by Production only). A changed loading reverses the earlier stock rows and posts new ones on the same date, and is refused on a closed day. **History** shows each step and each change with the old and new value (`mfg_audit_log`).

## Vehicle crates
The crates a dispatch vehicle took are on its trip (the trays loaded, or the number typed at loading). Production or Gate enters how many came back on **Vehicle Trips** (`POST /vehicle-trips/:id/crates`); until then all are missing. Penalty = missing crates x the Unit Setup rate (the rate at the time of the return is kept). The earlier typed crate register page was removed.

## Stock statement and product statement sections
**Job work** (`mfg_jobs`, `mfg_job_lines`, `lib/jobWork*.ts`): the Conversion page has "We convert for others" and "We send to others". A job has an owner and a converter (a dairy of the app, or an outside name such as a BMC), one material and what is to be made. What the owner *sent* is not typed: it is read from the tanker dispatches with mode of milk Conversion (dairy transfers and BMC direct dispatches, `mfg_jobs.source_ref`). The owner enters only *received back*, which moves stock in as `RECEIPT`, `doc_type` `job_work` (Whole Milk is not posted because tankers count it). The converter enters *received*, *used*, *made* and *sent back*; the owner's material never enters the converter's stock. Each dairy sees only the jobs where it is one of the two sides.

`/production/stock-statement/receipt` is the Conversion page (job work, above). Its two tabs are the only entry; the earlier direct conversion receipt was removed.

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

## Product Ledgers

`/production/ledger` is one ledger for every active product (opening, receipts, disposals, gain / loss, closing; Excel and PDF), read from `mfg_stock_ledger`, read only. Entries are typed on **Stocks → Add opening / entry** (`GET/POST /mfg/stock/entries`), listed there for a period and cancelled by a reversing row (`doc_type` `product_ledger_cancel`; older entries typed on Product Ledgers have `doc_type` `product_ledger` and are listed too). A statement-only product becomes a stock product on its first entry. The old quantity-only ledger tables and their API are no longer used by any screen.

## Daily Consumables

`/production/registers/consumables` is a report of the consumable items and pouches from `mfg_stock_ledger` (`lib/consumables.ts`): opening, received, used, balance and used day wise. Items are products of kind `consumable` (Kg or Nos) and counted pouches. Manual use is a `USED_ITEM` entry. The old consumables register has no screen now.

## Packing from the vehicle loading (Unit Setup: `vehicle_packs_milk` = 1)
Pouches loaded on a marketing vehicle (trays x pouches per tray, from the pack template) are packed milk: at the loading step the milk of the pouches (pouches x pack ml) leaves the milk stock at the stock's fat/SNF (`PACKING_MILK_OUT`), the pouches are made (`PACKING_OUTPUT`) and go out on the vehicle (`DISPATCH`) in one posting, so the pouch stock does not change and the made pouches are the packets made.
