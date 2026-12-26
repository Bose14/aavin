-- Daily registers of the audit index: consumables used, curd crate account with market vehicle penalty, employee attendance.
-- Additive only: one new table. These are records; they never move stock.
create table if not exists public.mfg_register_entries (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  register text not null check (register in ('consumables','crates','attendance')),
  entry_date date not null,
  name text not null,
  data jsonb not null default '{}'::jsonb,
  cancelled boolean not null default false,
  created_by bigint,
  created_by_name text,
  cancelled_by bigint,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mfg_register_entries_idx on public.mfg_register_entries (dairy_unit_id, register, entry_date);
-- one line per item or person in a day; a vehicle can have several trips
create unique index if not exists mfg_register_entries_once_idx on public.mfg_register_entries (dairy_unit_id, register, entry_date, lower(name))
  where not cancelled and register <> 'crates';
alter table public.mfg_register_entries enable row level security;
