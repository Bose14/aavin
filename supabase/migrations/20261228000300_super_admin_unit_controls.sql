-- Super Admin per-unit pause/resume, feature toggles, announcements, and audit log
-- Layered onto 20261228000200_super_admin.sql (platform_admins + dairy_team_status)

alter table public.dairy_units
  add column if not exists is_active boolean not null default true,
  add column if not exists paused_reason text,
  add column if not exists paused_at timestamptz,
  add column if not exists features jsonb not null default '{}'::jsonb,
  add column if not exists announcement text;

create table if not exists public.super_admin_audit_logs (
  id bigserial primary key,
  actor_user_id bigint references public.users(id) on delete set null,
  actor_email text not null,
  action text not null,
  target_unit_id bigint references public.dairy_units(id) on delete set null,
  target_user_id bigint references public.users(id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_super_admin_audit_created
  on public.super_admin_audit_logs (created_at desc);
