# Plant agent (QC analyzer files from the QC PC)

QC staff only use ResultsPlus (the analyzer software). It writes one UTF-16 XML file per analysed sample into a folder on the QC PC.
A small PowerShell agent on that PC sends each new file to Aavin; nobody logs in to Aavin there.

**Setup (once per PC):** Admin → Plant Agent → add an agent (a key is made and shown once) → type the folder ResultsPlus saves to → *Download setup file* (`AavinAgent-Setup.bat`, the key is inside) → on the QC PC double-click it and answer Yes to the Windows prompt.
It downloads `install-aavin-agent.ps1` from this site, writes `C:\AavinAgent\config.json` (readable by Administrators/SYSTEM only), and registers the scheduled task `AavinPlantAgent` (SYSTEM, at startup, restarts itself). Revoke the key in the same screen to switch an agent off.

**Agent** (`frontend/public/agent/aavin-agent.ps1`): every 30 s, lists `*.xml` (configurable) under the folder, newer than the install time minus N days; waits until a file is quiet for 5 s and not locked; POSTs it to `POST /agent/files` (`Authorization: Bearer avk_...`).
Files are **never moved or deleted** (the machine software keeps using them); `sent.json` remembers `path|size|mtime` of what was sent. 4xx refusals (except 401/403/408/429) are skipped for good; anything else is retried. Heartbeat every 60 s shows Online/Offline and waiting files on the screen.

**Server:** keys are stored as SHA-256 only; a key reaches only its own dairy unit and only `/agent/heartbeat` and `/agent/files` (the only routes besides `/cron/*` that are not user-authenticated). Files are stored as sent in `inbox_files` (max 5 MB; unique per unit + SHA-256, so a re-sent file is a "duplicate").
`lib/inboxParser.ts` `mapFile` → for a ResultsPlus sample file (`lib/analyzerXml.ts`) one row in `qc_analyzer_results` (unique per unit + the sample's Id, so "Map again" is safe): sample number, analysis time, instrument, key values (fat, SNF, protein, lactose, solids, acidity, pH, density, freezing point; a value the machine flags, e.g. "Out of range", is left empty) and all values as JSON.

**Not done yet:** linking a sample to a tanker / compartment. The file has no tanker number, only the sample number the QC operator typed; the rule (and an "unmatched" list) is added once the numbering is agreed. Not tested on a real Windows PC yet.

## Tanker samples → QC form

A tanker sample is named in ResultsPlus as `<DC>-<cell>`, with the **TANKER** product/profile selected: `13251-FC` is DC 13251, front cell. The cell can be `FC`, `MC`, `BC` or `RC` (rear = `BC`); upper/lower case, a space, `_`, `-` or nothing between the DC and the cell all work, and leading zeros do not matter (`0642` = `642`). Samples of other profiles (`PKT1`, `HMST2`, `RMST 1` …) are never read as a DC.

The server keeps the DC and the cell with the sample (`qc_analyzer_results.dc_number/dc_key/cell`). When the QC form of a trip opens, `GET /analyzer-quality/trip/:id` returns the newest reading per cell for the trip's DCs (ignored and control samples skipped) and the form fills **Fat, SNF and Acidity** of the matching cell rows, only where they are still empty. **Get from analyzer** asks again and replaces those three values (for a re-test). The lab checks and saves as before; a machine flag such as "Out of range" is shown in the note. Admin → Plant Agent → Analyzer samples shows each sample's DC and cell, and the vehicle of the trip that has that DC (or "no trip with this DC").

### QC completes by itself

When a tanker sample arrives (and again when the trip's gross weight is recorded), `lib/autoQc.ts` checks every open trip that carries the sample's DC. If the trip is **weighed**, its QC is **not recorded yet**, and **every cell it carries has a reading** (fat and SNF above zero), the QC stage is recorded as **accepted** through the same stage handler the QC screen uses (`recordStageAsSystem` in `routes/tanker.ts`, user "QC Analyzer (automatic)"), so the trip figures, litres and acknowledgements follow as usual.

- Per cell the newest reading is used; the trip's fat/SNF is the litres-weighted average; temperature left empty; the seal comes from the trip; remarks say it was automatic and list the samples and any machine flag (a flag such as "Out of range" does **not** stop it — decided with the user).
- A cell with no reading yet keeps the trip waiting (the lab can still fill the form by hand, with **Get from analyzer**).
- **Test fields**: each cell's four test groups are recorded as completed. The fields the analyzer measures hold the number **as the file shows it, also 0** (`lib/analyzerTests.ts`): Sugar = Sucrose / Glucose, Starch, Maltose, Salt, Urea, Neutralizers = Carbonate, Water = Freezing point depression, Ammonium Sulphate = Ammonium / Sulphate, Abnormal = Detergent / Formaldehyde / Melamine / Vegetable oil, Free Fatty Acid = FFA (only when the machine does not flag it "Out of range"). Everything the analyzer does not measure (temperature, organoleptic, antibiotic, aflatoxin, BR, MOT, RM, and any parameter the profile lacks) stays **empty**; the cell's temperature is empty too. Chemist = "QC Analyzer (automatic)". No Negative/Positive limit is applied.
- **Rejection**: a sample marked rejected in ResultsPlus (`<IsRejected>true`) rejects the trip (once it is weighed) with the reason "Rejected in the QC analyzer (ResultsPlus): sample <name>"; the newest sample of a cell decides, so a re-test that is not rejected clears an older rejected one. The lab can still reject from the QC screen.
- **Re-test after QC**: a newer test of a cell replaces that cell's fat, SNF, acidity and tests in the recorded QC (also one the lab entered or edited), whatever stage the trip has reached (not cancelled); average fat/SNF, litres and acknowledgements follow, with an audit entry. The accept / reject decision is not changed. An older file arriving late, or "Map again", changes nothing.
- A trip whose QC is already recorded is never recorded a second time; a failure to record is written in the file's message (Admin → Plant Agent → Files) and never loses the sample.

### The QC form's tests
The Tests part of the QC form shows, for each cell, **only the tests that have a value**, each as a **text box** (no Negative/Positive lists, no default values). Values that came from the analyzer file are there when the form opens; **+ Add test** opens a box for a test done by hand. One **Chemist Name** per cell. A cell counts as tested when it has at least one value. Opening a saved QC for edit loads the tests that were saved with it (`test_categories`).

### Everything the file holds, and when the file is deleted
- The QC entry keeps **all the values of the analyzer file** (`analyzer_readings`, per cell: sample, time, and every parameter with its unit and the machine flag: protein, lactose, pH, casein, density, FPD, adulterants ...). The QC form shows them under the tests (**All analyzer values**). Automatic QC stores them; a QC filled by hand with **Get from analyzer** stores them too.
- The raw XML file is **deleted once the tanker has left**: every sample read from the file is a tanker sample and every trip that carries its DC has exited (`POST /cron/cleanup-analyzer-files`, run daily by `.github/workflows/cleanup-analyzer-files.yml`). Only the file content goes (`content_base64` is emptied, `content_deleted_at` is set). The row (name, hash, status) stays, so the same file sent again is still a duplicate, and the values stay in `qc_analyzer_results` and in the QC entry. Plant samples (no tanker) and trips still on the way are never touched. Files page shows "File deleted (tanker left)". An admin can also delete one file by hand with the **Delete** button next to Download (asks first; same effect).
