-- Super admin v2: timed pause, announcement expiry and the portal union code of each dairy.
-- Adds columns only.
alter table public.dairy_units
  add column if not exists paused_until timestamptz,
  add column if not exists announcement_until timestamptz,
  add column if not exists portal_union_code text;
