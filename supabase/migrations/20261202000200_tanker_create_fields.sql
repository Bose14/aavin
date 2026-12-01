-- Optional metadata fields for Admin "Create Tanker" form
alter table public.tankers add column if not exists ownership_type text;
alter table public.tankers add column if not exists contract_period text;
