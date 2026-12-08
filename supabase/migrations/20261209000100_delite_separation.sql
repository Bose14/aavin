-- Delite flow: separation of whole milk into skim milk and cream (separation act chart).
create table if not exists public.mfg_separations (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  sep_no text generated always as ('SP-' || lpad(id::text, 5, '0')) stored,
  entry_date date not null,
  milk_l numeric(14,3) not null,
  milk_fat_pct numeric(8,4) not null,
  milk_snf_pct numeric(8,4) not null,
  cream_lots jsonb not null default '[]'::jsonb,
  milk_kg numeric(14,3) not null default 0,
  milk_kg_fat numeric(14,3) not null default 0,
  milk_kg_snf numeric(14,3) not null default 0,
  cream_l numeric(14,3) not null default 0,
  cream_kg numeric(14,3) not null default 0,
  cream_kg_fat numeric(14,3) not null default 0,
  cream_kg_snf numeric(14,3) not null default 0,
  skim_l numeric(14,3) not null default 0,
  skim_kg numeric(14,3) not null default 0,
  skim_kg_fat numeric(14,3) not null default 0,
  skim_kg_snf numeric(14,3) not null default 0,
  remarks text,
  status text not null default 'open' check (status in ('open','confirmed')),
  created_by bigint,
  confirmed_by bigint,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mfg_separations_unit_idx on public.mfg_separations (dairy_unit_id, entry_date);
alter table public.mfg_separations enable row level security;

create or replace function public.mfg_post_doc(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_type text := p ->> 'doc_type'; v_id bigint := (p ->> 'doc_id')::bigint; v_unit bigint := (p ->> 'dairy_unit_id')::bigint;
  v_status text; v_allow boolean; r jsonb; v_kg numeric; v_nos numeric; v_name text; v_date date := (p ->> 'date')::date;
begin
  if v_type = 'packing' then select status into v_status from mfg_packing_runs where id = v_id and dairy_unit_id = v_unit for update;
  elsif v_type = 'dispatch' then select status into v_status from mfg_dispatches where id = v_id and dairy_unit_id = v_unit for update;
  elsif v_type = 'dayclose' then select status into v_status from mfg_day_close where id = v_id and dairy_unit_id = v_unit for update;
  elsif v_type = 'separation' then select status into v_status from mfg_separations where id = v_id and dairy_unit_id = v_unit for update;
  else raise exception 'Unknown document type' using errcode = 'P0001'; end if;
  if v_status is null then raise exception 'Document not found' using errcode = 'P0001'; end if;
  if v_status = 'confirmed' then return v_id; end if;
  select coalesce(allow_negative_stock, false) into v_allow from mfg_settings where dairy_unit_id = v_unit;
  if not coalesce(v_allow, false) and v_type <> 'dayclose' then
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
  elsif v_type = 'dispatch' then update mfg_dispatches set status = 'confirmed', confirmed_by = (p ->> 'user_id')::bigint, confirmed_at = now() where id = v_id;
  elsif v_type = 'separation' then update mfg_separations set status = 'confirmed', confirmed_by = (p ->> 'user_id')::bigint, confirmed_at = now() where id = v_id;
  else update mfg_day_close set status = 'confirmed', confirmed_by = (p ->> 'user_id')::bigint, confirmed_at = now() where id = v_id; end if;
  insert into mfg_audit_log (dairy_unit_id, doc_type, doc_id, action, from_status, to_status, user_id, user_name)
  values (v_unit, v_type, v_id, 'confirm', 'open', 'confirmed', (p ->> 'user_id')::bigint, p ->> 'user_name');
  return v_id;
end $$;
revoke all on function public.mfg_post_doc(jsonb) from public, anon, authenticated;
