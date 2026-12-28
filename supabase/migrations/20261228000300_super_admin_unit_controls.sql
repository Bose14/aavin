-- Super admin per-dairy pause/resume, module switches and banner message.
-- Adds columns only. Changes are recorded in the existing audit_logs table (service role only).
alter table public.dairy_units
  add column if not exists is_active boolean not null default true,
  add column if not exists paused_reason text,
  add column if not exists paused_at timestamptz,
  add column if not exists features jsonb not null default '{}'::jsonb,
  add column if not exists announcement text;
