-- Fields the vehicle weighment report needs: crates on a dispatch vehicle, the weighbridge ticket number, who weighed it.
alter table public.mfg_vehicle_trips add column if not exists crates integer check (crates is null or crates >= 0);
alter table public.mfg_vehicle_trips add column if not exists ticket_no text;
alter table public.mfg_vehicle_trips add column if not exists signed_by text;
