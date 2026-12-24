-- A vehicle taking products out gets a gate pass (shared gate pass number sequence) after the gross weighment and before it goes out.
alter table public.mfg_vehicle_trips
  add column if not exists gate_pass_no text,
  add column if not exists gate_pass_at timestamptz,
  add column if not exists gate_pass_by text;
