-- Which production reports each dairy unit shows. No row = on (a new dairy sees every report until it switches one off).
create table if not exists public.mfg_unit_reports (
  dairy_unit_id bigint not null references public.dairy_units(id),
  report_key text not null,
  enabled boolean not null default true,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (dairy_unit_id, report_key)
);
alter table public.mfg_unit_reports enable row level security;
