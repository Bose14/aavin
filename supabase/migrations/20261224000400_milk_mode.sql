-- Why the milk leaves: chosen on both despatch forms. Older rows stay empty.
alter table public.tanker_trips add column if not exists milk_mode text check (milk_mode in ('sales', 'conversion', 'own_use'));
alter table public.dairy_transfers add column if not exists milk_mode text check (milk_mode in ('sales', 'conversion', 'own_use'));
