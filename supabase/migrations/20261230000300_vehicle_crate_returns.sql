-- Crates of a marketing vehicle: how many came back, when, and the penalty rate at that time.
alter table public.mfg_vehicle_trips
  add column if not exists crates_returned integer check (crates_returned >= 0),
  add column if not exists crates_returned_at timestamptz,
  add column if not exists crates_returned_by text,
  add column if not exists crate_penalty_rs numeric check (crate_penalty_rs >= 0);
