-- Job work: material one party gives another to convert, and what comes back.
-- A side is a dairy of this app (unit id) or an outside party (name only, e.g. a BMC).
create table if not exists public.mfg_jobs (
  id bigint generated always as identity primary key,
  owner_unit_id bigint references public.dairy_units (id),
  owner_name text not null,
  converter_unit_id bigint references public.dairy_units (id),
  converter_name text not null,
  material text not null,
  unit text not null,
  make_product text not null,
  remarks text,
  status text not null default 'open' check (status in ('open','closed')),
  created_by_unit bigint not null references public.dairy_units (id),
  created_by bigint,
  created_by_name text,
  created_at timestamptz not null default now(),
  check (owner_unit_id is not null or converter_unit_id is not null),
  check (owner_unit_id is distinct from converter_unit_id)
);
create index if not exists mfg_jobs_owner_idx on public.mfg_jobs (owner_unit_id);
create index if not exists mfg_jobs_converter_idx on public.mfg_jobs (converter_unit_id);

create table if not exists public.mfg_job_lines (
  id bigint generated always as identity primary key,
  job_id bigint not null references public.mfg_jobs (id),
  unit_id bigint not null references public.dairy_units (id),
  kind text not null check (kind in ('sent','received','used','made','returned','accepted')),
  entry_date date not null,
  product_name text not null,
  unit text not null,
  qty numeric(14,3) not null check (qty > 0),
  fat_pct numeric(8,4) not null default 0,
  snf_pct numeric(8,4) not null default 0,
  remarks text,
  cancelled boolean not null default false,
  created_by bigint,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists mfg_job_lines_job_idx on public.mfg_job_lines (job_id);

alter table public.mfg_jobs enable row level security;
alter table public.mfg_job_lines enable row level security;

-- One entry of a job, with its job (when new) and its stock movement, together.
create or replace function public.mfg_job_post(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_unit bigint := (p ->> 'unit_id')::bigint; v_job bigint := (p ->> 'job_id')::bigint; j jsonb := p -> 'job'; l jsonb := p -> 'line'; e jsonb := p -> 'ledger';
  v_row public.mfg_jobs%rowtype; v_line bigint; v_kg numeric; v_nos numeric; v_allow boolean; v_name text;
begin
  if v_job is null then
    insert into mfg_jobs (owner_unit_id, owner_name, converter_unit_id, converter_name, material, unit, make_product, remarks, created_by_unit, created_by, created_by_name)
    values ((j ->> 'owner_unit_id')::bigint, j ->> 'owner_name', (j ->> 'converter_unit_id')::bigint, j ->> 'converter_name', j ->> 'material', j ->> 'unit', j ->> 'make_product', j ->> 'remarks',
            v_unit, (p ->> 'user_id')::bigint, p ->> 'user_name')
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

-- A wrong entry is marked cancelled; its stock movement is reversed by a second row on the same date.
create or replace function public.mfg_job_cancel(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_unit bigint := (p ->> 'unit_id')::bigint; v_line bigint := (p ->> 'line_id')::bigint; v_done boolean; v_allow boolean; r record; v_name text;
begin
  select cancelled into v_done from mfg_job_lines where id = v_line and unit_id = v_unit for update;
  if v_done is null then raise exception 'Entry not found' using errcode = 'P0001'; end if;
  if v_done then raise exception 'This entry is already cancelled.' using errcode = 'P0001'; end if;
  -- taking a receipt back must not leave the stock below zero
  select coalesce(allow_negative_stock, false) into v_allow from mfg_settings where dairy_unit_id = v_unit;
  if not coalesce(v_allow, false) then
    for r in select product_id, qty_kg, qty_nos from mfg_stock_ledger where dairy_unit_id = v_unit and doc_type = 'job_work' and doc_id = v_line and (qty_kg > 0 or qty_nos > 0) loop
      perform 1 from production_products where id = r.product_id for update;
      if (select coalesce(sum(qty_kg), 0) - r.qty_kg < -0.001 or coalesce(sum(qty_nos), 0) - r.qty_nos < -0.001 from mfg_stock_ledger where dairy_unit_id = v_unit and product_id = r.product_id) then
        select name into v_name from production_products where id = r.product_id;
        raise exception 'It cannot be cancelled: % has already been used.', v_name using errcode = 'P0001';
      end if;
    end loop;
  end if;
  update mfg_job_lines set cancelled = true where id = v_line;
  insert into mfg_stock_ledger (dairy_unit_id, entry_date, product_id, qty_kg, kg_fat, kg_snf, qty_l, qty_nos, movement_type, doc_type, doc_id, note, created_by)
  select dairy_unit_id, entry_date, product_id, -qty_kg, -kg_fat, -kg_snf, -qty_l, -qty_nos, movement_type, 'job_work_cancel', doc_id, note, (p ->> 'user_id')::bigint
  from mfg_stock_ledger where dairy_unit_id = v_unit and doc_type = 'job_work' and doc_id = v_line;
  return v_line;
end $$;

revoke all on function public.mfg_job_post(jsonb) from public, anon, authenticated;
revoke all on function public.mfg_job_cancel(jsonb) from public, anon, authenticated;
grant execute on function public.mfg_job_post(jsonb) to service_role;
grant execute on function public.mfg_job_cancel(jsonb) to service_role;
