# Aavin Project Profile

Verified from the repository at commit `232586a` (main, 2026-12-21). Each fact cites where it was
checked. Facts marked **Unverified** could not be confirmed from the repository and must not be treated
as true in a review. Update this file when the architecture changes.

## Stack

| Part | Verified | Where |
|---|---|---|
| Frontend | React 19, Vite 8, TypeScript ~7, React Router 7, TanStack Query 5, axios, recharts | `frontend/package.json` |
| Frontend lint | oxlint with `frontend/.oxlintrc.json` | `frontend/package.json` `lint` |
| Backend | Node 22 (CI), Express 5, TypeScript 5 strict (CommonJS), zod 4, helmet, pino, pdfkit, exceljs | `backend/package.json`, `backend/tsconfig.json`, `.github/workflows/ci.yml` |
| Database | Supabase Postgres + Supabase Auth; 49 migrations in `supabase/migrations`, older SQL in `supabase/legacy` | `supabase/` |
| Hosting | Backend on Render (`backend/render.yaml`, `aavin.onrender.com`), frontend on Netlify (`frontend/netlify.toml`) | those files |
| Schedulers | GitHub Actions: `keep-warm.yml` (pings `/health` every 10 min), `portal-sync.yml` (hourly `POST /cron/portal-sync` with `CRON_SECRET`), `portal-catch-up.yml` (daily, same route with `{catchUp:true}`: re-reads the last 31 days for late portal uploads), `cleanup-analyzer-files.yml` (daily `POST /cron/cleanup-analyzer-files`: empties the raw analyzer file of tankers that have exited) | `.github/workflows/` |
| Tests | `node --test` on `.mjs` files: backend 39 files (222 tests, run against compiled `dist/`), frontend 7 files (72 tests) | `backend/tests`, `frontend/tests` |

No root `package.json`, no monorepo tool, no E2E or browser tests, no coverage tool.

## Data flow (verified)

```
Browser (React) ──Bearer JWT──> Express API (Render) ──service-role key──> Supabase Postgres
      │                                │
      └── Supabase Auth only ──────────┘ (backend verifies the JWT with supabase.auth.getUser)
      └── one RLS-protected read: own `users` row + joined teams, dairy_units, bmcs (AuthContext.tsx)
```

- Browser Supabase calls: only `supabase.auth.*` (sign-in, session, refresh, sign-out, `updateUser` for
  password change) and the own-profile read in `frontend/src/context/AuthContext.tsx` `fetchProfile`.
  No other `supabase.from/rpc/storage` calls in `frontend/src`.
- Backend Supabase client uses `SUPABASE_SERVICE_ROLE_KEY` (`backend/src/supabase.ts`), with a startup
  check that the key really has the service_role role. RLS is bypassed server-side, so **scoping is enforced
  in code** (stated in `CLAUDE.md`).
- Env vars that reach the browser: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`.
- Server-only env vars: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `PORTAL_EMAIL`,
  `PORTAL_PASSWORD`, `PORTAL_API_BASE`, `PORTAL_UNION_CODE`, `PORTAL_UNIT_IDS`, `FRONTEND_URL`, `NODE_ENV`,
  `LOG_LEVEL`, `PORT`.

## Authentication, roles and scope (verified)

- `backend/src/middleware/auth.ts`: Bearer token → `supabase.auth.getUser` → `users` row by
  `auth_user_id` → role from the team code. Rejects inactive users, inactive teams (except ADMIN), BMC logins
  without a BMC and deactivated BMCs. Verified sessions are cached for up to 5 minutes (never past token
  expiry) and the cache is cleared after any non-GET on `/users`, `/teams`, `/bmcs`.
- Roles: `admin`, `gate`, `qc`, `unloading`, `bmc`, `production` (team codes ADMIN, GATE, QC, UNLOADING, BMC,
  PRODUCTION); `sub_role` also exists on users.
- `requireRole(...roles)` in `middleware/requireRole.ts`.
- Dairy-unit scope: taken from `req.profile.dairy_unit_id` in routes and stores; no route reads a dairy unit
  id from the request body, query or params (grep at this commit). Each user belongs to one dairy unit.
- BMC scope: `bmcFilter()` in `middleware/scope.ts`; a BMC login is pinned to its own BMC, a BMC login with no
  BMC matches nothing.
- All 16 business routers call `router.use(authMiddleware)`. `/cron/*` uses `CRON_SECRET` with
  `timingSafeEqual`; `/health` is public.
- `/agent/*` (plant agent on the QC PC: `routes/plantAgent.ts` `agentRouter`) is the second route group without a person's login: it needs an agent key
  (`Authorization: Bearer avk_...`, only its SHA-256 stored in `agent_keys`, revocable), reaches only that key's dairy unit and only `/agent/heartbeat` and
  `/agent/files`. `/plant-agent/*` (admin: keys, received files, analyzer samples) uses `authMiddleware` + `requireRole`. See `docs/plant-agent.md`.
- Routers without any `requireRole`: `analytics` (in-handler admin check on `/bmcs`, `bmcFilter` elsewhere),
  `milk` (read-only, `bmcFilter`), `dairyUnits` (lists all dairy unit names to any signed-in user).
- Tests covering this: `backend/tests/security.test.mjs`, `backend/tests/unitScoping.test.mjs`.

## Database and RLS (verified from migrations only)

- Every table created in `supabase/migrations` has `enable row level security` (61 tables).
- A migration revokes all table, sequence and function privileges from `anon` and `authenticated`; only
  `grant select on users, teams, dairy_units, bmcs to authenticated` is restored
  (`20261127000100_restore_profile_read_grants.sql`).
- Policies: `users_read_own` (own row), `dairy_units_read` (all rows), `teams_read` (all rows),
  `bmcs_read_own_zone` (BMCs of the user's own dairy unit).
- Atomic postings via RPCs `mfg_post_batch` / `mfg_post_doc`; gate pass numbers via `next_gate_pass_no()`
  (service_role only).
- **Unverified:** that the live Supabase project matches these migrations (policies, grants, RLS flags), and
  whether objects from `supabase/legacy` still exist there.

## Security controls in place (verified)

helmet with HSTS; CORS allow-list from `FRONTEND_URL` (localhost only in dev); in-memory per-IP rate limits
(general 600/min, users/teams writes 60, export/analytics 120, portal-sync writes 30, cron 20); JSON body limit
1 MB; central error handler returns generic 5xx messages; pino logs with redaction of authorization, cookie,
password, temp_password; `Cache-Control: private, no-cache`; Netlify CSP and security headers.

## Commands (verified: all ran and passed at this commit)

Run from the folder shown. Frontend build and tests need the three dummy `VITE_*` values from CI.

| Purpose | Folder | Command | Result at 232586a |
|---|---|---|---|
| Install | backend | `npm ci` | ok |
| Type check + tests | backend | `npm test` (runs `tsc` then `node --test tests/*.test.mjs`) | 222/222 pass |
| Dependency audit | backend | `npm audit --omit=dev --audit-level=critical` | exit 0; 2 **high** (exceljs → unzipper), below CI threshold |
| Install | frontend | `npm ci` (also `npm ci` in backend: some frontend tests compile backend code) | ok |
| Lint | frontend | `npm run lint` | exit 0, 93 warnings |
| Tests | frontend | `npm test` | 72/72 pass |
| Type check + build | frontend | `npm run build` (`tsc -b && vite build`) | ok (chunk-size warning) |
| Dependency audit | frontend | `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities |

Env for frontend: `VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=ci-placeholder VITE_API_URL=http://localhost:4000`.

There is no backend lint, no format check, no coverage command, and no local Supabase/DB test setup. Do not
invent them.

## Known risk areas (from CLAUDE.md, not yet reviewed)

- ~45 backend `any` sites in dynamic JSON (`routes/tanker.ts`, `routes/export.ts`, `LegacyTripRow`).
- `routes/analytics.ts` reads fields that do not exist on timeline steps; throughput/duration figures are
  empty.
- Backend and frontend `tankerJourney.ts` have drifted.
- Plant pages still hand-build tables (`LEGACY_RAW_TABLES`).
- Supabase Auth leaked-password protection is off (dashboard setting, **Unverified** from the repo).
- In-memory auth cache and rate limits are per process; correct only while Render runs one instance.

## Super admin (added 2026-12)
- A super admin is a login listed in `platform_admins` (service key only). It runs no dairy: outside `/super` it can only read, in every dairy, except logins (`POST`/`PATCH /users`, never delete). Dairy admins cannot list, edit or reset it (`lib/platformAdmins.ts`).
- With the `X-View-Dairy` header it is scoped to another dairy as its admin, **GET/HEAD only, `/users` writes excepted** (`lib/viewDairy.ts`, applied in `authMiddleware`). The header is ignored for everyone else and by `/super`.
- `/super/*` is super admin only: dairy overview and usage, create/edit a dairy, create a dairy admin login.
- Per dairy the super admin can pause/resume, switch modules off and set a banner (`/super/controls`, `/super/announcement`, columns on `dairy_units`); changes are in `audit_logs` (`entity_type = dairy_unit`). Pause and module switches are enforced in `authMiddleware` / `requireFeature`; tanker screens and union reports are only hidden in the app. The super admin is never paused out. `/super/logins` lists all logins, moves one between dairies, grants/removes super admin (never its own) and signs a login out (`super_sign_out` SQL function).
- A pause and a banner can have an end time (`paused_until`, `announcement_until`), applied in `authMiddleware` and the frontend. The portal union code of a dairy is `dairy_units.portal_union_code` (env defaults stay for Namakkal). These three columns come from `20261229000100_super_admin_v2.sql`; the code falls back to the old columns until it has run.
- `/super/dairies/:id/diagnostics` (portal syncs, plant agents, teams) and the health alerts/setup readiness in the overview are super admin only.
- Team on/off is per dairy (`dairy_team_status`); `teams.active` is only the platform default.

## Job work (added 2026-12)
- `mfg_jobs` / `mfg_job_lines` are the one place where two dairies read the same record: a job is visible to its owner and converter dairy only (`listJobs` filters on both ids), each side may make only its own entry kinds (`lib/jobWork.ts`), and each side's stock is only ever changed by itself. RLS is on with no policies; `mfg_job_post` / `mfg_job_cancel` are for the service role.
