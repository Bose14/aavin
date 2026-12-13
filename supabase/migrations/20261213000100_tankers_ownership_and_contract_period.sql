-- The Create / Edit Tanker form has Type (ownership) and Contract Period; the columns were never created,
-- so editing failed and creating silently dropped them.
alter table public.tankers add column if not exists ownership_type text, add column if not exists contract_period text;
notify pgrst, 'reload schema';
