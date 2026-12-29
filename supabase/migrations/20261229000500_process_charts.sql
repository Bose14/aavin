-- Process charts: one product split into other products by a template set on the product (Whole Milk -> Skim Milk + Cream,
-- Cream -> Butter + Butter Milk, any other). Two new tables only (the products obtained are kept in the template row), the
-- separations entered so far are copied into the new chart table, and mfg_post_doc accepts the document type 'process'.
-- The old mfg_separations table is dropped by the next migration, once the app no longer reads it.
create table if not exists public.mfg_process_templates (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  product_id bigint not null references public.production_products (id),
  is_active boolean not null default true,
  outputs jsonb not null default '[]'::jsonb, -- [{product_id, role: typed|balancing, qty_uom: L|kg, snf_mode: entered|formula}]
  updated_at timestamptz not null default now(),
  unique (dairy_unit_id, product_id)
);
create table if not exists public.mfg_process_charts (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  chart_no text generated always as ('PS-' || lpad(id::text, 5, '0')) stored,
  entry_date date not null,
  product_id bigint not null references public.production_products (id),
  template_id bigint references public.mfg_process_templates (id),
  input jsonb not null,
  lines jsonb not null default '[]'::jsonb,
  result jsonb not null default '{}'::jsonb,
  remarks text,
  status text not null default 'open' check (status in ('open','confirmed')),
  created_by bigint,
  confirmed_by bigint,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mfg_process_charts_unit_idx on public.mfg_process_charts (dairy_unit_id, entry_date);
alter table public.mfg_process_templates enable row level security;
alter table public.mfg_process_charts enable row level security;

-- the Whole Milk template of every unit that has separations: Skim Milk (what is left) + Cream
insert into public.mfg_process_templates (dairy_unit_id, product_id, is_active, outputs)
select distinct s.dairy_unit_id, w.id, true, jsonb_build_array(
  jsonb_build_object('product_id', k.id, 'role', 'balancing', 'qty_uom', 'L', 'snf_mode', 'entered'),
  jsonb_build_object('product_id', c.id, 'role', 'typed', 'qty_uom', 'L', 'snf_mode', 'formula'))
from public.mfg_separations s
join public.production_products w on w.dairy_unit_id = s.dairy_unit_id and w.code = 'WHOLE_MILK'
join public.production_products k on k.dairy_unit_id = s.dairy_unit_id and k.code = 'SKIM_MILK'
join public.production_products c on c.dairy_unit_id = s.dairy_unit_id and c.code = 'CREAM'
on conflict (dairy_unit_id, product_id) do nothing;

-- every separation so far becomes a process chart with the figures it was posted with (the stock rows stay as they are)
insert into public.mfg_process_charts (dairy_unit_id, entry_date, product_id, template_id, input, lines, result, remarks, status, created_by, confirmed_by, confirmed_at, created_at)
select s.dairy_unit_id, s.entry_date, w.id, t.id,
  jsonb_build_object('qty', s.milk_l, 'uom', 'L', 'fat_pct', s.milk_fat_pct, 'snf_pct', s.milk_snf_pct),
  (select coalesce(jsonb_agg(jsonb_build_object('product_id', c.id, 'qty', (l ->> 'litres')::numeric, 'fat_pct', (l ->> 'fat_pct')::numeric, 'snf_pct', null)), '[]'::jsonb) from jsonb_array_elements(s.cream_lots) l),
  jsonb_build_object('status', 'OK', 'errors', '[]'::jsonb, 'in_l', s.milk_l, 'in_kg', s.milk_kg, 'in_sg', case when s.milk_l > 0 then s.milk_kg / s.milk_l else 1 end, 'in_kg_fat', s.milk_kg_fat, 'in_kg_snf', s.milk_kg_snf,
    'out_kg', s.cream_kg + s.skim_kg, 'out_kg_fat', s.cream_kg_fat + s.skim_kg_fat, 'out_kg_snf', s.cream_kg_snf + s.skim_kg_snf, 'loss_kg', 0, 'loss_kg_fat', 0, 'loss_kg_snf', 0,
    'lines', jsonb_build_array(
      jsonb_build_object('product_id', k.id, 'role', 'balancing', 'uom', 'L', 'qty_l', s.skim_l, 'qty_kg', s.skim_kg, 'fat_pct', case when s.skim_kg > 0 then s.skim_kg_fat / s.skim_kg * 100 else 0 end,
        'snf_pct', case when s.skim_kg > 0 then s.skim_kg_snf / s.skim_kg * 100 else 0 end, 'sg', case when s.skim_l > 0 then s.skim_kg / s.skim_l else 1 end, 'kg_fat', s.skim_kg_fat, 'kg_snf', s.skim_kg_snf, 'from_balance', true, 'lots', '[]'::jsonb),
      jsonb_build_object('product_id', c.id, 'role', 'typed', 'uom', 'L', 'qty_l', s.cream_l, 'qty_kg', s.cream_kg, 'fat_pct', case when s.cream_kg > 0 then s.cream_kg_fat / s.cream_kg * 100 else 0 end,
        'snf_pct', case when s.cream_kg > 0 then s.cream_kg_snf / s.cream_kg * 100 else 0 end, 'sg', case when s.cream_l > 0 then s.cream_kg / s.cream_l else 1 end, 'kg_fat', s.cream_kg_fat, 'kg_snf', s.cream_kg_snf, 'from_balance', false,
        'lots', (select coalesce(jsonb_agg(jsonb_build_object('qty_l', (l ->> 'litres')::numeric, 'fat_pct', (l ->> 'fat_pct')::numeric)), '[]'::jsonb) from jsonb_array_elements(s.cream_lots) l)))),
  trim(coalesce(s.remarks || ' ', '') || 'Moved from ' || s.sep_no), s.status, s.created_by, s.confirmed_by, s.confirmed_at, s.created_at
from public.mfg_separations s
join public.production_products w on w.dairy_unit_id = s.dairy_unit_id and w.code = 'WHOLE_MILK'
join public.production_products k on k.dairy_unit_id = s.dairy_unit_id and k.code = 'SKIM_MILK'
join public.production_products c on c.dairy_unit_id = s.dairy_unit_id and c.code = 'CREAM'
join public.mfg_process_templates t on t.dairy_unit_id = s.dairy_unit_id and t.product_id = w.id
where not exists (select 1 from public.mfg_process_charts x where x.dairy_unit_id = s.dairy_unit_id and x.remarks like '%Moved from ' || s.sep_no);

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
  elsif v_type = 'process' then select status into v_status from mfg_process_charts where id = v_id and dairy_unit_id = v_unit for update;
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
  elsif v_type = 'process' then update mfg_process_charts set status = 'confirmed', confirmed_by = (p ->> 'user_id')::bigint, confirmed_at = now() where id = v_id;
  else update mfg_day_close set status = 'confirmed', confirmed_by = (p ->> 'user_id')::bigint, confirmed_at = now() where id = v_id; end if;
  insert into mfg_audit_log (dairy_unit_id, doc_type, doc_id, action, from_status, to_status, user_id, user_name)
  values (v_unit, v_type, v_id, 'confirm', 'open', 'confirmed', (p ->> 'user_id')::bigint, p ->> 'user_name');
  return v_id;
end $$;
revoke all on function public.mfg_post_doc(jsonb) from public, anon, authenticated;
