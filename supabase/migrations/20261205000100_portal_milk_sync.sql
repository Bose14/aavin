-- Milk collected per BMC per day, pulled from the external portal. Kept apart from the app's own milk entries.
-- One row per (dairy unit, portal BMC code, date); a re-sync only writes when a value actually changed.
create table if not exists public.portal_sync_runs (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  started_by bigint,
  range_from date not null,
  range_to date not null,
  status text not null default 'running' check (status in ('running','ok','failed')),
  fetched int not null default 0,
  inserted int not null default 0,
  updated int not null default 0,
  unchanged int not null default 0,
  unmatched jsonb not null default '[]'::jsonb,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists portal_sync_runs_unit_idx on public.portal_sync_runs (dairy_unit_id, id desc);

create table if not exists public.portal_milk_collections (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  bmc_code text not null,
  bmc_id bigint references public.bmcs (id),
  bmc_name text not null,
  collection_date date not null,
  morning_cans int,
  morning_litres numeric(12,2),
  evening_cans int,
  evening_litres numeric(12,2),
  row_hash text not null,
  first_synced_at timestamptz not null default now(),
  last_changed_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (dairy_unit_id, bmc_code, collection_date)
);
create index if not exists portal_milk_collections_date_idx on public.portal_milk_collections (dairy_unit_id, collection_date);

-- What a row held before a later correction at the portal.
create table if not exists public.portal_milk_history (
  id bigint generated always as identity primary key,
  collection_id bigint not null references public.portal_milk_collections (id) on delete cascade,
  run_id bigint references public.portal_sync_runs (id),
  old_values jsonb not null,
  new_values jsonb not null,
  changed_at timestamptz not null default now()
);

alter table public.portal_sync_runs enable row level security;
alter table public.portal_milk_collections enable row level security;
alter table public.portal_milk_history enable row level security;
