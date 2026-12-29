-- A job made from a tanker dispatch remembers which one; the material sent is read from the dispatch itself.
alter table public.mfg_jobs add column if not exists source_ref text;
create unique index if not exists mfg_jobs_source_idx on public.mfg_jobs (owner_unit_id, source_ref) where source_ref is not null;

create or replace function public.mfg_job_post(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_unit bigint := (p ->> 'unit_id')::bigint; v_job bigint := (p ->> 'job_id')::bigint; j jsonb := p -> 'job'; l jsonb := p -> 'line'; e jsonb := p -> 'ledger';
  v_row public.mfg_jobs%rowtype; v_line bigint; v_kg numeric; v_nos numeric; v_allow boolean; v_name text;
begin
  if v_job is null and j ->> 'source_ref' is not null then
    -- the same dispatch never gets a second job
    perform pg_advisory_xact_lock(hashtext(v_unit::text || ':' || (j ->> 'source_ref')));
    select id into v_job from mfg_jobs where owner_unit_id = v_unit and source_ref = j ->> 'source_ref';
  end if;
  if v_job is null then
    insert into mfg_jobs (owner_unit_id, owner_name, converter_unit_id, converter_name, material, unit, make_product, remarks, created_by_unit, created_by, created_by_name, source_ref)
    values ((j ->> 'owner_unit_id')::bigint, j ->> 'owner_name', (j ->> 'converter_unit_id')::bigint, j ->> 'converter_name', j ->> 'material', j ->> 'unit', j ->> 'make_product', j ->> 'remarks',
            v_unit, (p ->> 'user_id')::bigint, p ->> 'user_name', j ->> 'source_ref')
    returning id into v_job;
  end if;
  select * into v_row from mfg_jobs where id = v_job for update;
  if v_row.id is null or (v_row.owner_unit_id is distinct from v_unit and v_row.converter_unit_id is distinct from v_unit) then
    raise exception 'Job not found' using errcode = 'P0001';
  end if;
  if v_row.status <> 'open' then raise exception 'This job is closed.' using errcode = 'P0001'; end if;
  insert into mfg_job_lines (job_id, unit_id, kind, entry_date, product_name, unit, qty, fat_pct, snf_pct, remarks, created_by, created_by_name)
  values (v_job, v_unit, l ->> 'kind', (l ->> 'entry_date')::date, l ->> 'product_name', l ->> 'unit', (l ->> 'qty')::numeric,
          coalesce((l ->> 'fat_pct')::numeric, 0), coalesce((l ->> 'snf_pct')::numeric, 0), l ->> 'remarks', (p ->> 'user_id')::bigint, p ->> 'user_name')
  returning id into v_line;
  if e is not null and jsonb_typeof(e) = 'object' then
    select coalesce(allow_negative_stock, false) into v_allow from mfg_settings where dairy_unit_id = v_unit;
    if not coalesce(v_allow, false) then
      perform 1 from production_products where id = (e ->> 'product_id')::bigint and dairy_unit_id = v_unit for update;
      select coalesce(sum(qty_kg), 0), coalesce(sum(qty_nos), 0) into v_kg, v_nos from mfg_stock_ledger where dairy_unit_id = v_unit and product_id = (e ->> 'product_id')::bigint;
      select name into v_name from production_products where id = (e ->> 'product_id')::bigint;
      if coalesce((e ->> 'qty_kg')::numeric, 0) < 0 and v_kg + (e ->> 'qty_kg')::numeric < -0.001 then
        raise exception 'Not enough % in stock (% KG available)', v_name, round(v_kg, 1) using errcode = 'P0001';
      end if;
      if coalesce((e ->> 'qty_nos')::numeric, 0) < 0 and v_nos + (e ->> 'qty_nos')::numeric < -0.001 then
        raise exception 'Not enough % in stock (% available)', v_name, round(v_nos, 0) using errcode = 'P0001';
      end if;
    end if;
    insert into mfg_stock_ledger (dairy_unit_id, entry_date, product_id, qty_kg, kg_fat, kg_snf, qty_l, qty_nos, movement_type, doc_type, doc_id, note, created_by)
    values (v_unit, (l ->> 'entry_date')::date, (e ->> 'product_id')::bigint, coalesce((e ->> 'qty_kg')::numeric, 0), coalesce((e ->> 'kg_fat')::numeric, 0), coalesce((e ->> 'kg_snf')::numeric, 0),
            (e ->> 'qty_l')::numeric, coalesce((e ->> 'qty_nos')::numeric, 0), e ->> 'movement_type', 'job_work', v_line, e ->> 'note', (p ->> 'user_id')::bigint);
  end if;
  return v_job;
end $$;

