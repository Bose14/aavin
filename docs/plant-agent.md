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
