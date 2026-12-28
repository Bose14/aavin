-- Super admin, and team on/off per dairy.
-- platform_admins: logins that may look into every dairy and add dairies. Only the backend (service key) reads or writes it,
-- so nobody can make themselves a super admin from the browser.
create table if not exists public.platform_admins (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  created_at   timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from anon, authenticated;

-- A team switched off by one dairy stays on for the others (teams.active remains the default for all).
create table if not exists public.dairy_team_status (
  dairy_unit_id bigint not null references public.dairy_units(id) on delete cascade,
  team_code     text not null,
  active        boolean not null,
  updated_at    timestamptz not null default now(),
  primary key (dairy_unit_id, team_code)
);
alter table public.dairy_team_status enable row level security;
revoke all on public.dairy_team_status from anon, authenticated;
grant select on public.dairy_team_status to authenticated;
drop policy if exists dairy_team_status_read_own on public.dairy_team_status;
create policy dairy_team_status_read_own on public.dairy_team_status for select to authenticated
  using (dairy_unit_id in (select u.dairy_unit_id from public.users u where u.auth_user_id = (select auth.uid())));
