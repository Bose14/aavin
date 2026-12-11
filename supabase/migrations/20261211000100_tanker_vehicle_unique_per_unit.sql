-- A vehicle number must be unique within a dairy unit, not across all units: the same tanker can serve
-- several dairies (and the Test unit mirrors Namakkal's tankers).
create unique index if not exists uq_tankers_vehicle_unit
  on public.tankers (dairy_unit_id, upper(regexp_replace(vehicle_number, '[^A-Za-z0-9]'::text, ''::text, 'g'::text)));
drop index if exists public.uq_tankers_vehicle;
