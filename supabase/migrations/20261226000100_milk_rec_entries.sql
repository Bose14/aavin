-- Daily figures of the Milk Disposal Account that no other screen records (tank-wise silo stock, waiting tankers, curd pouches).
create table if not exists public.milk_rec_entries (
  dairy_unit_id bigint not null references public.dairy_units(id),
  entry_date date not null,
  data jsonb not null default '{}'::jsonb,
  updated_by bigint,
  updated_at timestamptz not null default now(),
  primary key (dairy_unit_id, entry_date)
);
-- only the backend (service key) reads and writes it
alter table public.milk_rec_entries enable row level security;
