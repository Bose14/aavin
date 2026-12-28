-- Ends every session of one login. Only the backend (service role) may call it.
create or replace function public.super_sign_out(p_auth_user_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from auth.sessions where user_id = p_auth_user_id;
$$;
revoke all on function public.super_sign_out(uuid) from public, anon, authenticated;
grant execute on function public.super_sign_out(uuid) to service_role;
