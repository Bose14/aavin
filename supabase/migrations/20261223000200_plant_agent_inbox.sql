-- Plant agent: a small program on a plant PC sends the files dropped in a folder (QC machine reports, ...) to Aavin.
-- agent_keys: one secret key per agent (only its hash is stored). inbox_files: every file received, kept as sent so it can be mapped again later.
create table if not exists public.agent_keys (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units(id),
  name text not null,
  key_hash text not null unique,
  key_prefix text not null,
  created_at timestamptz not null default now(),
  created_by text,
  last_seen_at timestamptz,
  agent_version text,
  agent_host text,
  pending_files integer,
  revoked_at timestamptz
);
create table if not exists public.inbox_files (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units(id),
  source text not null default 'qc',
  file_name text not null,
  sha256 text not null,
  size_bytes integer not null,
  content_base64 text not null,
  file_modified_at timestamptz,
  status text not null default 'received' check (status in ('received', 'mapped', 'unmatched', 'error')),
  message text,
  mapped_to jsonb,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  agent_key_id bigint references public.agent_keys(id),
  unique (dairy_unit_id, sha256)
);
create index if not exists inbox_files_unit_received on public.inbox_files (dairy_unit_id, received_at desc);
alter table public.agent_keys enable row level security;
alter table public.inbox_files enable row level security;

-- QC analyzer (ResultsPlus) samples read from the XML files an agent sends: one row per analysed sample.
-- Linking a sample to a tanker / compartment is done from sample_number (rule added once the numbering is known); the raw file stays in inbox_files.
create table if not exists public.qc_analyzer_results (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units(id),
  sample_guid text not null,
  sample_number text not null,
  analysed_at timestamptz,
  instrument_model text,
  instrument_serial text,
  profile_name text,
  is_ignored boolean not null default false,
  is_rejected boolean not null default false,
  is_control boolean not null default false,
  fat_pct numeric,
  snf_pct numeric,
  protein_pct numeric,
  lactose_pct numeric,
  solids_pct numeric,
  acidity_pct numeric,
  ph numeric,
  density numeric,
  freezing_point numeric,
  results jsonb not null default '[]'::jsonb,
  inbox_file_id bigint references public.inbox_files(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (dairy_unit_id, sample_guid)
);
create index if not exists qc_analyzer_results_unit_time on public.qc_analyzer_results (dairy_unit_id, analysed_at desc);
alter table public.qc_analyzer_results enable row level security;
