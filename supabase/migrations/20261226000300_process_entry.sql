-- Process entry (churning, ghee, powder, khoa, paneer, ice cream, packing into tins), plant capacity and stock held for other unions.
-- Additive only: new tables and one new function. Nothing existing is altered.
create table if not exists public.mfg_process_types (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  name text not null,
  norm_fat_loss_pct numeric(6,3),
  norm_snf_loss_pct numeric(6,3),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists mfg_process_types_name_idx on public.mfg_process_types (dairy_unit_id, lower(name));

create table if not exists public.mfg_conversions (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  conv_no text generated always as ('CV-' || lpad(id::text, 5, '0')) stored,
  process_id bigint not null references public.mfg_process_types (id),
  entry_date date not null,
  lines jsonb not null,
  is_packing boolean not null default false,
  in_kg_fat numeric(14,3) not null default 0,
  in_kg_snf numeric(14,3) not null default 0,
  out_kg_fat numeric(14,3) not null default 0,
  out_kg_snf numeric(14,3) not null default 0,
  remarks text,
  status text not null default 'posted' check (status in ('posted','cancelled')),
  created_by bigint,
  created_by_name text,
  cancelled_by bigint,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mfg_conversions_unit_idx on public.mfg_conversions (dairy_unit_id, entry_date);

create table if not exists public.mfg_capacities (
  dairy_unit_id bigint not null references public.dairy_units (id),
  product_id bigint not null references public.production_products (id),
  per_day numeric(14,3) not null check (per_day > 0),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (dairy_unit_id, product_id)
);

create table if not exists public.mfg_party_entries (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  entry_date date not null,
  party text not null,
  product_id bigint not null references public.production_products (id),
  entry_type text not null check (entry_type in ('opening','receipt','disposal')),
  qty numeric(14,3) not null check (qty > 0),
  fat_pct numeric(8,4) not null default 0,
  snf_pct numeric(8,4) not null default 0,
  remarks text,
  cancelled boolean not null default false,
  created_by bigint,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists mfg_party_entries_unit_idx on public.mfg_party_entries (dairy_unit_id, entry_date);

alter table public.mfg_process_types enable row level security;
alter table public.mfg_conversions enable row level security;
alter table public.mfg_capacities enable row level security;
alter table public.mfg_party_entries enable row level security;

-- Posts (or cancels) one process entry and its stock movements together.
create or replace function public.mfg_post_conversion(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_unit bigint := (p ->> 'dairy_unit_id')::bigint; v_id bigint := (p ->> 'cancel_id')::bigint; v_date date := (p ->> 'entry_date')::date;
  v_user bigint := (p ->> 'user_id')::bigint; v_ledger jsonb := p -> 'ledger'; v_status text; v_allow boolean; r record; v_have numeric; v_name text;
begin
  perform pg_advisory_xact_lock(hashtext('mfg_conversion'), v_unit::int);
  if v_id is not null then
    select status, entry_date into v_status, v_date from mfg_conversions where id = v_id and dairy_unit_id = v_unit for update;
    if v_status is null then raise exception 'Entry not found' using errcode = 'P0001'; end if;
    if v_status = 'cancelled' then raise exception 'This entry is already cancelled' using errcode = 'P0001'; end if;
    select jsonb_agg(jsonb_build_object('product_id', product_id, 'qty_kg', -qty_kg, 'kg_fat', -kg_fat, 'kg_snf', -kg_snf, 'qty_l', -qty_l, 'qty_nos', -qty_nos,
      'movement_type', movement_type, 'note', note)) into v_ledger from mfg_stock_ledger where dairy_unit_id = v_unit and doc_type = 'conversion' and doc_id = v_id;
  end if;
  if exists (select 1 from mfg_day_close where dairy_unit_id = v_unit and status = 'confirmed' and close_date >= v_date) then
    raise exception 'The day % is already closed', v_date using errcode = 'P0001';
  end if;
  select coalesce(allow_negative_stock, false) into v_allow from mfg_settings where dairy_unit_id = v_unit;
  if not coalesce(v_allow, false) then
    for r in select (e ->> 'product_id')::bigint as product_id, sum(coalesce((e ->> 'qty_kg')::numeric, 0)) as kg, sum(coalesce((e ->> 'qty_nos')::numeric, 0)) as nos
             from jsonb_array_elements(v_ledger) e group by 1 loop
      select name into v_name from production_products where id = r.product_id and dairy_unit_id = v_unit;
      if r.kg < 0 then
        select coalesce(sum(qty_kg), 0) into v_have from mfg_stock_ledger where dairy_unit_id = v_unit and product_id = r.product_id;
        if v_have + r.kg < -0.001 then raise exception 'Not enough % in stock (% KG available, % KG needed)', v_name, round(v_have, 1), round(-r.kg, 1) using errcode = 'P0001'; end if;
      end if;
      if r.nos < 0 then
        select coalesce(sum(qty_nos), 0) into v_have from mfg_stock_ledger where dairy_unit_id = v_unit and product_id = r.product_id;
        if v_have + r.nos < -0.001 then raise exception 'Not enough % in stock (% available)', v_name, round(v_have, 0) using errcode = 'P0001'; end if;
      end if;
    end loop;
  end if;
  if v_id is null then
    insert into mfg_conversions (dairy_unit_id, process_id, entry_date, lines, is_packing, in_kg_fat, in_kg_snf, out_kg_fat, out_kg_snf, remarks, created_by, created_by_name)
    values (v_unit, (p ->> 'process_id')::bigint, v_date, p -> 'lines', (p ->> 'is_packing')::boolean, (p ->> 'in_kg_fat')::numeric, (p ->> 'in_kg_snf')::numeric,
            (p ->> 'out_kg_fat')::numeric, (p ->> 'out_kg_snf')::numeric, p ->> 'remarks', v_user, p ->> 'user_name')
    returning id into v_id;
  else
    update mfg_conversions set status = 'cancelled', cancelled_by = v_user, cancelled_at = now() where id = v_id;
  end if;
  insert into mfg_stock_ledger (dairy_unit_id, entry_date, product_id, qty_kg, kg_fat, kg_snf, qty_l, qty_nos, movement_type, doc_type, doc_id, note, created_by)
  select v_unit, v_date, (e ->> 'product_id')::bigint, coalesce((e ->> 'qty_kg')::numeric, 0), coalesce((e ->> 'kg_fat')::numeric, 0), coalesce((e ->> 'kg_snf')::numeric, 0),
         (e ->> 'qty_l')::numeric, coalesce((e ->> 'qty_nos')::numeric, 0), e ->> 'movement_type', 'conversion', v_id, e ->> 'note', v_user
  from jsonb_array_elements(v_ledger) e;
  return v_id;
end $$;
revoke all on function public.mfg_post_conversion(jsonb) from public, anon, authenticated;
grant execute on function public.mfg_post_conversion(jsonb) to service_role;
