-- Portal milk data at full detail: one row per BMC, day, shift and collection society (cluster),
-- plus a per-BMC per-shift summary calculated from it. Replaces the cans/litres-only portal_milk_collections.
create table if not exists public.portal_milk_details (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  bmc_code text not null,
  bmc_id bigint references public.bmcs (id),
  bmc_name text not null,
  collection_date date not null,
  shift text not null check (shift in ('M','E')),
  society_code text not null,
  society_name text not null,
  cans int not null default 0,
  litres numeric(12,2) not null default 0,
  fat numeric(6,2) not null default 0,
  snf numeric(6,2) not null default 0,
  kg_fat numeric(12,3) not null default 0,
  kg_snf numeric(12,3) not null default 0,
  row_hash text not null,
  first_synced_at timestamptz not null default now(),
  last_changed_at timestamptz not null default now(),
  unique (dairy_unit_id, bmc_code, collection_date, shift, society_code)
);
create index if not exists portal_milk_details_day_idx on public.portal_milk_details (dairy_unit_id, collection_date, bmc_code);

-- Totals and (litre-weighted) average fat / SNF per BMC and shift.
create table if not exists public.portal_milk_shifts (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  bmc_code text not null,
  bmc_id bigint references public.bmcs (id),
  bmc_name text not null,
  collection_date date not null,
  shift text not null check (shift in ('M','E')),
  societies int not null default 0,
  cans int not null default 0,
  litres numeric(12,2) not null default 0,
  kg_fat numeric(12,3) not null default 0,
  kg_snf numeric(12,3) not null default 0,
  avg_fat numeric(6,2) not null default 0,
  avg_snf numeric(6,2) not null default 0,
  updated_at timestamptz not null default now(),
  unique (dairy_unit_id, bmc_code, collection_date, shift)
);
create index if not exists portal_milk_shifts_day_idx on public.portal_milk_shifts (dairy_unit_id, collection_date);

-- What a row held before a later correction (or removal) at the portal.
create table if not exists public.portal_milk_detail_history (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null,
  run_id bigint references public.portal_sync_runs (id),
  action text not null check (action in ('edit','remove')),
  detail_key text not null,
  old_values jsonb not null,
  new_values jsonb,
  changed_at timestamptz not null default now()
);
create index if not exists portal_milk_detail_history_unit_idx on public.portal_milk_detail_history (dairy_unit_id, changed_at desc);

alter table public.portal_sync_runs add column if not exists removed int not null default 0;

alter table public.portal_milk_details enable row level security;
alter table public.portal_milk_shifts enable row level security;
alter table public.portal_milk_detail_history enable row level security;
