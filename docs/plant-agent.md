# Plant agent (files from a plant PC)

A PowerShell program (`frontend/public/agent/aavin-agent.ps1`, installed by `install-aavin-agent.ps1`) runs on a plant PC as a scheduled task.
Every 30 s it takes each finished file from a watch folder, POSTs it to `POST /agent/files` (key in `Authorization: Bearer avk_...`), and on success moves it to the archive folder.
A file the server refuses for good (4xx other than 401/403/408/429) goes to the errors folder; anything else stays and is retried.

- Keys: Admin → Plant Agent. Only the SHA-256 of a key is stored; the key is shown once. A key reaches only its own dairy unit and only `/agent/heartbeat` and `/agent/files`. These are the only routes besides `/cron/*` that are not user-authenticated.
- Files are stored as sent in `inbox_files` (max 5 MB, unique per unit + SHA-256, so a re-sent file is a "duplicate" and is still archived by the agent).
- `lib/inboxParser.ts` `mapFile` turns a file into entries. It is a stub until the QC machine's real report format is known; "Map again" re-runs it over stored files.
- Not tested on a real Windows PC yet.
