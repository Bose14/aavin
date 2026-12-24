-- BMC milk sent straight to another union: a tanker trip that never comes to our plant.
-- direct_receipt is what that union reported back (header and compartment lines).
alter table public.tanker_trips add column if not exists direct_dispatch boolean not null default false;
alter table public.tanker_trips add column if not exists direct_receipt jsonb;
