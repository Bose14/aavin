-- Milk receipt entry: one form (filled at the gate from the BMC's physical despatch note) creates the trip, every BMC's
-- loadings and the "vehicle entered" stage in one atomic call.
--   * the note's serial number is the DC number and is unique across all tankers of a dairy unit
--   * each BMC line carries its own advice number
--   * per cell: COB (clot on boiling) result, manhole seal (cell_seal_no) and valve seal
--   * cell capacities are not checked: only the cells that exist and the total capacity of the tanker

alter table public.trip_loadings add column if not exists advice_no text;
alter table public.trip_loadings add column if not exists valve_seal_no text;
alter table public.trip_loadings add column if not exists cob text;
alter table public.trip_loadings drop constraint if exists trip_loadings_cob_check;
alter table public.trip_loadings add constraint trip_loadings_cob_check check (cob is null or cob in ('Negative', 'Positive'));
alter table public.tanker_trips add column if not exists route_name text;

create or replace function public.receive_tanker_note(p jsonb)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_tanker    public.tankers%rowtype;
  v_trip      public.tanker_trips%rowtype;
  v_bmc       public.bmcs%rowtype;
  v_line      jsonb;
  v_row       jsonb;
  v_cell      jsonb;
  v_qty       numeric;
  v_dc        text := nullif(btrim(p ->> 'dc_number'), '');
  v_req       text := nullif(p ->> 'client_request_id', '');
  v_existing  bigint;
  v_at        timestamptz := coalesce((p ->> 'dispatch_at')::timestamptz, now());
  v_entered   timestamptz := coalesce((p ->> 'entered_at')::timestamptz, now());
  v_user      bigint := nullif(p ->> 'created_by', '')::bigint;
  v_total     numeric;
begin
  if v_dc is null then
    raise exception 'DC number is required' using errcode = 'P0001';
  end if;

  if v_req is not null then
    select l.trip_id into v_existing from public.trip_loadings l where l.client_request_id = v_req limit 1;
    if v_existing is not null then
      return v_existing;
    end if;
  end if;

  select * into v_tanker from public.tankers where id = (p ->> 'tanker_id')::bigint for update;
  if not found or not v_tanker.is_active then
    raise exception 'Tanker not found or inactive' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.trip_loadings l join public.tanker_trips t on t.id = l.trip_id
     where l.dc_number = v_dc and t.dairy_unit_id = v_tanker.dairy_unit_id and t.status <> 'cancelled'
  ) then
    raise exception 'DC number % is already recorded', v_dc using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.tanker_trips
     where tanker_id = v_tanker.id and exited_at is null and status <> 'cancelled'
  ) then
    raise exception 'Tanker % already has a trip in progress at the dairy', v_tanker.vehicle_number using errcode = 'P0001';
  end if;

  insert into public.tanker_trips
    (tanker_id, dairy_unit_id, trip_date, cells, capacity_litres, driver_name, driver_phone, route_name,
     destination_id, status, entered_at, created_by)
  values
    (v_tanker.id, v_tanker.dairy_unit_id,
     coalesce((p ->> 'trip_date')::date, (v_at at time zone 'Asia/Kolkata')::date),
     v_tanker.cells, v_tanker.total_capacity_litres,
     nullif(p ->> 'driver_name', ''), nullif(p ->> 'driver_phone', ''), nullif(p ->> 'route_name', ''),
     v_tanker.destination_id, 'vehicle_entered', v_entered, v_user)
  returning * into v_trip;

  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    select * into v_bmc from public.bmcs where id = (v_line ->> 'bmc_id')::bigint;
    if not found or v_bmc.dairy_unit_id is distinct from v_tanker.dairy_unit_id then
      raise exception 'A BMC on the note does not belong to this dairy unit' using errcode = 'P0001';
    end if;

    for v_row in select * from jsonb_array_elements(v_line -> 'loadings') loop
      v_qty := (v_row ->> 'quantity_litres')::numeric;
      if v_qty is null or v_qty <= 0 then
        raise exception 'Quantity must be greater than zero' using errcode = 'P0001';
      end if;

      select c into v_cell from jsonb_array_elements(v_trip.cells) c where c ->> 'cell_key' = v_row ->> 'cell_key';
      if v_cell is null then
        raise exception 'Tanker % has no cell %', v_tanker.vehicle_number, v_row ->> 'cell_key' using errcode = 'P0001';
      end if;
      insert into public.trip_loadings
        (trip_id, bmc_id, cell_key, dc_number, advice_no, outlet_seal_no, cell_seal_no, valve_seal_no, shift, milk_type,
         quantity_litres, fat_pct, snf_pct, temperature, cob, dispatch_time_text, dispatch_at, client_request_id, created_by)
      values
        (v_trip.id, v_bmc.id, v_row ->> 'cell_key', v_dc, nullif(btrim(v_line ->> 'advice_no'), ''),
         nullif(p ->> 'outlet_seal_no', ''), nullif(v_row ->> 'manhole_seal_no', ''), nullif(v_row ->> 'valve_seal_no', ''),
         nullif(p ->> 'shift', ''), coalesce(nullif(v_row ->> 'milk_type', ''), nullif(p ->> 'milk_type', ''), 'RCM'),
         v_qty, nullif(v_row ->> 'fat_pct', '')::numeric, nullif(v_row ->> 'snf_pct', '')::numeric,
         nullif(v_row ->> 'temperature', '')::numeric, nullif(v_row ->> 'cob', ''),
         nullif(p ->> 'dispatch_time_text', ''), v_at, v_req, v_user);
    end loop;
  end loop;

  select coalesce(sum(quantity_litres), 0) into v_total from public.trip_loadings where trip_id = v_trip.id;
  if v_total <= 0 then
    raise exception 'The note has no milk on it' using errcode = 'P0001';
  end if;
  if v_total > v_trip.capacity_litres then
    raise exception 'The note carries % litres, more than the tanker capacity of %', v_total, v_trip.capacity_litres using errcode = 'P0001';
  end if;
  update public.tanker_trips set loaded_litres = v_total where id = v_trip.id;

  -- the gate entry is part of the same form
  insert into public.trip_stages (trip_id, stage_key, team, status, data, done_by, done_by_name, done_at)
  values (v_trip.id, 'vehicle_entered', 'gate', 'done', coalesce(p -> 'stage_data', '{}'::jsonb), v_user,
          nullif(p ->> 'done_by_name', ''), v_entered);

  return v_trip.id;
end;
$$;
