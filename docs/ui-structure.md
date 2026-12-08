# Dashboard structure

Every screen is assembled from the same few pieces, so a person who has used one page can use any page.
Before writing markup or styles for a page, find the piece below that already does the job.

## Page skeleton

```tsx
<Page>
  <PageHeader title="…" subtitle="…">{/* actions: + New … */}</PageHeader>
  {error && <ErrorBanner message={error} onRetry={load} />}
  {/* 1. summary cards (optional)  2. filters / entry form  3. the data */}
</Page>
```

`Page` and `PageHeader` come from `components/PageLayout`. Every page has them (a test enforces it).

## Which piece for which data

| Showing… | Use | Notes |
|---|---|---|
| A list of records people search, sort, page through | `DataTable` (`components/DataTable`) | Columns are `DataColumn<T>[]` defined next to the page. Row click via `onRowClick`, actions in a last column, date/month/status filters via `filters` (download buttons in `filterActions`), totals via `footerCell` + `showTotalsRow`. Pass `loading` – it shows the page loader. |
| A report or statement (fixed columns, totals row, grouped headers) | `DataTable` with `paginate={false}`, `dense`, and `headerGroups` for the grouped header row | Every row on one page, no pager. `searchable={false}` when search makes no sense. `renderDetail` shows an expandable breakdown under a row. |
| A grid people type numbers into | `<table className="data-grid">` inside `GridCard` (or `className="card table-scroll"`) | Numbers right-aligned by default; `className="l"` on a cell for text, `"c"` to centre; add `data-grid--tight` for dense statements. Inputs inside use `className="cell-input"`. |
| A period report that mirrors an Excel sheet with grouped headers | `SheetReportPage` with a `SheetReportConfig` | Month / week / custom period bar, Excel + PDF download, 31-day view limit and totals row come for free. See `AdminBmcDmr.tsx` for a 50-line example. |
| A one-line "add a …" form | `FormBar` + `Field` (`components/FormKit`) with `className="field-input"` | `Field size="sm"` for narrow, `"grow"` to fill the row. |
| A date / month filter above a report | `<div className="rf-bar">` with `<label className="rf-field">` and `className="rf-input"` | Or use `filters` on `DataTable` when the data is a `DataTable`. |
| A big number or KPI | `StatCard` | |
| A status word | `StatusBadge tone="green|amber|red|grey|indigo"` | |
| Errors / confirmations | `ErrorBanner`, `ConfirmDialog` | |
| Loading | `PageLoader` (full page) – never a custom spinner | |

## Rules

1. **No inline-styled `<table>`.** Lists, reports and statements → `DataTable`; entry grids with inputs → `data-grid`. (`tests/ui_structure.test.mjs`)
2. **No per-page style objects for cells or inputs** (`const cell = {…}`, `const inp = {…}`). Add a class to `index.css` instead and use it everywhere.
3. **No per-page helpers that already exist in `lib/format.ts`**: `ddmmyyyy`, `formatDateDDMMYYYY`, `formatNumber`, `formatLitres`, `addDaysIso`, `getLocalTodayIso`, `triggerBlobDownload`. If you need a new one, add it there.
4. **Two pages that differ only in endpoint and columns are one page with config** (see `SheetReportPage`). Copy-pasting a page is the wrong move.
5. **Buttons**: `btn btn-primary` for the main action, `btn btn-secondary` for others, `btn-sm` inside tables.
6. **Tamil/English**: pages that already read `useTranslation()` keep both languages for new strings.
7. Keep a screen's data loading in the page (one `load()` with `useCallback`), and presentational pieces in `components/`.

## Legacy screens still on hand-built tables

`GateOperations`, `QCLab`, `UnloadingBay`, `CcToCcForm`, `ReceiptEntryModal`, `TankerDetailsModal`. They are listed in
`LEGACY_RAW_TABLES` in `tests/ui_structure.test.mjs`. When you touch one, convert its tables and remove it from that list.
These three plant pages are also the largest files (3–4 k lines); split them into step components as you convert them.

## Backend counterpart (same idea: one way to do each thing)

| Need | Use |
|---|---|
| Date / rounding / `num` / `todayIst` / `addDays` | `backend/src/lib/common.ts` |
| Error answer from a route | `fail(res, req, err, KnownError…)` in `lib/http.ts` – known errors pass their message, everything else is a generic 500 |
| "Only this BMC's data" for a BMC login | `bmcFilter(req, requested)` in `middleware/scope.ts` – never write `role === 'bmc' ? …` by hand |
| Numeric id in the URL | `numericParams(router, 'id')` in `middleware/idParams.ts` |
| Rate limit | `rateLimit({ max })` in `middleware/rateLimit.ts` |
| Body shape check | `validateBody(schema)` with a zod schema from `schemas/` |
| Role check | `router.use(requireRole(...))` at the top of the router |
