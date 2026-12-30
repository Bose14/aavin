-- A marketing vehicle trip can be corrected after a step: who changed it last and when. Old and new values are in mfg_audit_log.
alter table public.mfg_vehicle_trips
  add column if not exists edited_at timestamptz,
  add column if not exists edited_by text;
