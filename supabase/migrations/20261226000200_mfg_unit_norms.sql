-- Norms (numbers the production screens and reports use) a dairy unit has changed. No row = the standard value from lib/unitNorms.ts.
create table if not exists public.mfg_unit_norms (
  dairy_unit_id bigint not null references public.dairy_units(id),
  norm_key text not null,
  value numeric not null,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (dairy_unit_id, norm_key)
);
alter table public.mfg_unit_norms enable row level security;
