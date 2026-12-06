-- Delite flow part 3: packing (with consumables) and dispatch (gate pass and weighment).
alter table public.production_products drop constraint if exists production_products_kind_check;
alter table public.production_products add constraint production_products_kind_check check (kind is null or kind in ('ingredient','milk_variant','finished','consumable'));
alter table public.production_products drop constraint if exists production_products_unit_check;
alter table public.production_products add constraint production_products_unit_check check (unit in ('L','Kg','Nos'));
alter table public.mfg_stock_ledger add column if not exists qty_nos numeric(16,4) not null default 0;

drop view if exists public.v_mfg_stock;
create view public.v_mfg_stock with (security_invoker = true) as
  select dairy_unit_id, product_id, location, owner,
         sum(qty_kg) as qty_kg, sum(kg_fat) as kg_fat, sum(kg_snf) as kg_snf,
         sum(coalesce(qty_l, 0)) as qty_l, sum(qty_nos) as qty_nos
  from public.mfg_stock_ledger
  group by dairy_unit_id, product_id, location, owner;

alter table public.mfg_settings add column if not exists weighment_tolerance_kg numeric(10,3);

create table if not exists public.mfg_pack_templates (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  milk_product_id bigint not null references public.production_products (id),
  pack_product_id bigint not null references public.production_products (id),
  film_product_id bigint references public.production_products (id),
  crate_product_id bigint references public.production_products (id),
  name text not null,
  pack_ml numeric(10,2) not null,
  pouches_per_crate integer not null default 12,
  film_std_kg_per_1000 numeric(10,4),
  is_active boolean not null default true,
  unique (dairy_unit_id, pack_product_id)
);

create table if not exists public.mfg_packing_runs (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  run_no text generated always as ('PK-' || lpad(id::text, 5, '0')) stored,
  entry_date date not null,
  template_id bigint not null references public.mfg_pack_templates (id),
  milk_l numeric(14,3) not null,
  milk_kg numeric(14,3) not null default 0,
  pouches_packed integer not null default 0,
  burst_pouches integer not null default 0,
  spilled_l numeric(14,3) not null default 0,
  film_kg numeric(12,3) not null default 0,
  crates_used integer not null default 0,
  film_std_kg numeric(12,3),
  crates_std integer,
  unaccounted_l numeric(14,3) not null default 0,
  reason text,
  remarks text,
  status text not null default 'open' check (status in ('open','confirmed')),
  created_by bigint,
  confirmed_by bigint,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.mfg_dispatches (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  dispatch_no text generated always as ('DS-' || lpad(id::text, 5, '0')) stored,
  gate_pass_no text generated always as ('GP-' || lpad(id::text, 5, '0')) stored,
  entry_date date not null,
  template_id bigint not null references public.mfg_pack_templates (id),
  vehicle_no text,
  driver text,
  destination text,
  pouches integer not null,
  expected_kg numeric(14,3) not null default 0,
  gross_kg numeric(14,3),
  tare_kg numeric(14,3),
  net_kg numeric(14,3),
  diff_kg numeric(14,3),
  reason text,
  remarks text,
  status text not null default 'open' check (status in ('open','confirmed')),
  created_by bigint,
  confirmed_by bigint,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.mfg_pack_templates enable row level security;
alter table public.mfg_packing_runs enable row level security;
alter table public.mfg_dispatches enable row level security;

-- One atomic posting call for packing runs and dispatches.
create or replace function public.mfg_post_doc(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_type text := p ->> 'doc_type'; v_id bigint := (p ->> 'doc_id')::bigint; v_unit bigint := (p ->> 'dairy_unit_id')::bigint;
  v_status text; v_allow boolean; r jsonb; v_kg numeric; v_nos numeric; v_name text; v_date date := (p ->> 'date')::date;
begin
  if v_type = 'packing' then select status into v_status from mfg_packing_runs where id = v_id and dairy_unit_id = v_unit for update;
  elsif v_type = 'dispatch' then select status into v_status from mfg_dispatches where id = v_id and dairy_unit_id = v_unit for update;
  else raise exception 'Unknown document type' using errcode = 'P0001'; end if;
  if v_status is null then raise exception 'Document not found' using errcode = 'P0001'; end if;
  if v_status = 'confirmed' then return v_id; end if;
  select coalesce(allow_negative_stock, false) into v_allow from mfg_settings where dairy_unit_id = v_unit;
  if not coalesce(v_allow, false) then
    for r in select * from jsonb_array_elements(p -> 'ledger') loop
      select coalesce(sum(qty_kg), 0), coalesce(sum(qty_nos), 0) into v_kg, v_nos from mfg_stock_ledger where dairy_unit_id = v_unit and product_id = (r ->> 'product_id')::bigint;
      select name into v_name from production_products where id = (r ->> 'product_id')::bigint;
      if coalesce((r ->> 'qty_kg')::numeric, 0) < 0 and v_kg + (r ->> 'qty_kg')::numeric < -0.001 then
        raise exception 'Not enough % in stock (% KG available)', v_name, round(v_kg, 1) using errcode = 'P0001';
      end if;
      if coalesce((r ->> 'qty_nos')::numeric, 0) < 0 and v_nos + (r ->> 'qty_nos')::numeric < -0.001 then
        raise exception 'Not enough % in stock (% available)', v_name, round(v_nos, 0) using errcode = 'P0001';
      end if;
    end loop;
  end if;
  insert into mfg_stock_ledger (dairy_unit_id, entry_date, product_id, qty_kg, kg_fat, kg_snf, qty_l, qty_nos, movement_type, doc_type, doc_id, note, created_by)
  select v_unit, v_date, (e ->> 'product_id')::bigint, coalesce((e ->> 'qty_kg')::numeric, 0), coalesce((e ->> 'kg_fat')::numeric, 0), coalesce((e ->> 'kg_snf')::numeric, 0),
         (e ->> 'qty_l')::numeric, coalesce((e ->> 'qty_nos')::numeric, 0), e ->> 'movement_type', v_type, v_id, e ->> 'note', (p ->> 'user_id')::bigint
  from jsonb_array_elements(p -> 'ledger') e;
  if v_type = 'packing' then update mfg_packing_runs set status = 'confirmed', confirmed_by = (p ->> 'user_id')::bigint, confirmed_at = now() where id = v_id;
  else update mfg_dispatches set status = 'confirmed', confirmed_by = (p ->> 'user_id')::bigint, confirmed_at = now() where id = v_id; end if;
  insert into mfg_audit_log (dairy_unit_id, doc_type, doc_id, action, from_status, to_status, user_id, user_name)
  values (v_unit, v_type, v_id, 'confirm', 'open', 'confirmed', (p ->> 'user_id')::bigint, p ->> 'user_name');
  return v_id;
end $$;
revoke all on function public.mfg_post_doc(jsonb) from public, anon, authenticated;

-- Seed: Delite 500 ml pouch, film and crates for the unit that has the Delite template.
do $$
declare u record; v_milk bigint; v_pack bigint; v_film bigint; v_crate bigint;
begin
  for u in select distinct dairy_unit_id from public.production_products where code = 'DELITE' and kind = 'milk_variant' loop
    select id into v_milk from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'DELITE';
    insert into public.production_products (dairy_unit_id, code, name, unit, sort_order, kind) values (u.dairy_unit_id, 'DELITE_500', 'Delite 500 ml Pouch', 'Nos', 905, 'finished') on conflict do nothing;
    insert into public.production_products (dairy_unit_id, code, name, unit, sort_order, kind) values (u.dairy_unit_id, 'FILM', 'Packing Film', 'Kg', 906, 'consumable') on conflict do nothing;
    insert into public.production_products (dairy_unit_id, code, name, unit, sort_order, kind) values (u.dairy_unit_id, 'CRATE', 'Crates', 'Nos', 907, 'consumable') on conflict do nothing;
    select id into v_pack from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'DELITE_500';
    select id into v_film from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'FILM';
    select id into v_crate from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'CRATE';
    insert into public.mfg_pack_templates (dairy_unit_id, milk_product_id, pack_product_id, film_product_id, crate_product_id, name, pack_ml, pouches_per_crate)
    values (u.dairy_unit_id, v_milk, v_pack, v_film, v_crate, 'Delite 500 ml', 500, 12) on conflict do nothing;
  end loop;
end $$;
