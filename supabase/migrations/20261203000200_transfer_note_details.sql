-- CC to CC despatch note: litres, fat, SNF, COB, temperature, MBRT and seal per compartment, plus the
-- transporter, approved / alternate vehicle, arrival and anticipated delivery times and who sealed / tested / signed.
alter table public.dairy_transfers add column if not exists cells jsonb;
alter table public.dairy_transfers add column if not exists transporter text;
alter table public.dairy_transfers add column if not exists vehicle_status text;
alter table public.dairy_transfers add column if not exists empty_arrival_at timestamptz;
alter table public.dairy_transfers add column if not exists expected_delivery_at timestamptz;
alter table public.dairy_transfers add column if not exists top_seal_no text;
alter table public.dairy_transfers add column if not exists door_seal_no text;
alter table public.dairy_transfers add column if not exists sealed_by text;
alter table public.dairy_transfers add column if not exists tested_by text;
alter table public.dairy_transfers add column if not exists incharge_name text;
alter table public.dairy_transfers drop constraint if exists dairy_transfers_vehicle_status_check;
alter table public.dairy_transfers add constraint dairy_transfers_vehicle_status_check check (vehicle_status is null or vehicle_status in ('Approved', 'Alternate'));

-- A load may use any of the three compartments whatever the tanker was registered with: the cell is recorded on
-- the trip when it is first used.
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
  v_qty       numeric;
  v_key       text;
  v_cells     jsonb;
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
  v_cells := v_trip.cells;

  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    select * into v_bmc from public.bmcs where id = (v_line ->> 'bmc_id')::bigint;
    if not found or v_bmc.dairy_unit_id is distinct from v_tanker.dairy_unit_id then
      raise exception 'A BMC on the note does not belong to this dairy unit' using errcode = 'P0001';
    end if;

    for v_row in select * from jsonb_array_elements(v_line -> 'loadings') loop
      v_qty := (v_row ->> 'quantity_litres')::numeric;
      v_key := v_row ->> 'cell_key';
      if v_qty is null or v_qty <= 0 then
        raise exception 'Quantity must be greater than zero' using errcode = 'P0001';
      end if;
      if not exists (select 1 from jsonb_array_elements(v_cells) c where c ->> 'cell_key' = v_key) then
        v_cells := v_cells || jsonb_build_array(jsonb_build_object('cell_key', v_key, 'capacity_litres', 0));
      end if;
      insert into public.trip_loadings
        (trip_id, bmc_id, cell_key, dc_number, advice_no, outlet_seal_no, cell_seal_no, valve_seal_no, shift, milk_type,
         quantity_litres, fat_pct, snf_pct, temperature, cob, dispatch_time_text, dispatch_at, client_request_id, created_by)
      values
        (v_trip.id, v_bmc.id, v_key, v_dc, nullif(btrim(v_line ->> 'advice_no'), ''),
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
  update public.tanker_trips set loaded_litres = v_total, cells = v_cells where id = v_trip.id;

  insert into public.trip_stages (trip_id, stage_key, team, status, data, done_by, done_by_name, done_at)
  values (v_trip.id, 'vehicle_entered', 'gate', 'done', coalesce(p -> 'stage_data', '{}'::jsonb), v_user,
          nullif(p ->> 'done_by_name', ''), v_entered);

  return v_trip.id;
end;
$$;
