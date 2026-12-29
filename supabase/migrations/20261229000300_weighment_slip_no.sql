-- One running number for weighment slips, shared by tankers and marketing vehicles. It is taken when a slip is first opened.
create sequence if not exists public.weighment_slip_no_seq start 1;
revoke all on sequence public.weighment_slip_no_seq from anon, authenticated;
alter table public.tanker_trips add column if not exists weighment_slip_no bigint;
alter table public.mfg_vehicle_trips add column if not exists weighment_slip_no bigint;

create or replace function public.take_weighment_slip_no(p_kind text, p_id bigint, p_unit bigint) returns bigint
language plpgsql security definer set search_path = public as $$
declare n bigint;
begin
  if p_kind = 'tanker' then
    update public.tanker_trips set weighment_slip_no = coalesce(weighment_slip_no, nextval('public.weighment_slip_no_seq'))
      where id = p_id and dairy_unit_id = p_unit returning weighment_slip_no into n;
  elsif p_kind = 'vehicle' then
    update public.mfg_vehicle_trips set weighment_slip_no = coalesce(weighment_slip_no, nextval('public.weighment_slip_no_seq'))
      where id = p_id and dairy_unit_id = p_unit returning weighment_slip_no into n;
  end if;
  return n;
end $$;
revoke all on function public.take_weighment_slip_no(text, bigint, bigint) from public, anon, authenticated;
grant execute on function public.take_weighment_slip_no(text, bigint, bigint) to service_role;
