-- Vehicle trips of a production dairy unit: gate entry, weighments, loading / receiving by production, vehicle out.
-- dispatch = products sent out (tare first, load, gross). purchase = products bought in (gross first, unload, tare).
create table if not exists public.mfg_vehicle_trips (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  trip_no text generated always as ('VT-' || lpad(id::text, 5, '0')) stored,
  direction text not null check (direction in ('dispatch','purchase')),
  entry_date date not null,
  vehicle_no text not null,
  driver text,
  driver_phone text,
  party text,
  purpose text,
  stage text not null default 'at_gate' check (stage in ('at_gate','first_weighed','production_done','second_weighed','out','cancelled')),
  entered_at timestamptz not null default now(),
  tare_kg numeric(14,3),
  tare_at timestamptz,
  gross_kg numeric(14,3),
  gross_at timestamptz,
  net_kg numeric(14,3),
  expected_kg numeric(14,3),
  diff_kg numeric(14,3),
  reason text,
  production_at timestamptz,
  production_by bigint,
  out_at timestamptz,
  remarks text,
  created_by bigint,
  created_at timestamptz not null default now()
);
create index if not exists mfg_vehicle_trips_unit_date_idx on public.mfg_vehicle_trips (dairy_unit_id, entry_date);
create table if not exists public.mfg_vehicle_trip_items (
  id bigint generated always as identity primary key,
  trip_id bigint not null references public.mfg_vehicle_trips (id),
  product_id bigint not null references public.production_products (id),
  qty numeric(14,3) not null check (qty > 0),
  uom text not null check (uom in ('nos','kg'))
);
create index if not exists mfg_vehicle_trip_items_trip_idx on public.mfg_vehicle_trip_items (trip_id);
alter table public.mfg_vehicle_trips enable row level security;
alter table public.mfg_vehicle_trip_items enable row level security;
revoke all on public.mfg_vehicle_trips, public.mfg_vehicle_trip_items from anon, authenticated;
