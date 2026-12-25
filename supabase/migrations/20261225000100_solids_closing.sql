-- Closing stock (quantity, fat %, SNF %) typed each day for the Total Solids Summary; the next day's opening.
create table if not exists public.solids_closing (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units(id),
  entry_date date not null,
  line text not null,
  qty numeric not null default 0 check (qty >= 0),
  fat_pct numeric not null default 0,
  snf_pct numeric not null default 0,
  updated_by bigint,
  updated_at timestamptz not null default now(),
  unique (dairy_unit_id, entry_date, line)
);
-- only the backend (service key) reads and writes it
alter table public.solids_closing enable row level security;
