-- Manufacturing, phase 1: product templates, production requests and preparation charts.
-- Products reuse production_products. Every calculated chart value is stored as a snapshot; nothing here is typed by users.
alter table public.production_products add column if not exists kind text
  check (kind in ('milk_variant','by_product','ingredient','consumable'));

create table if not exists public.mfg_settings (
  dairy_unit_id bigint primary key references public.dairy_units (id),
  sg_a numeric(8,4) not null default 0.2,
  sg_b numeric(8,4) not null default 0.36,
  sg_div numeric(8,2) not null default 250,
  cream_snf_div numeric(8,2) not null default 11,
  ok_band_pct numeric(8,4) not null default 0.1,   -- chart is OK when |DIFF| <= this % of the target kg of that solid
  self_approve boolean not null default true,       -- planner approves own chart unless a nominated approver is set
  approver_user_id bigint,
  allow_negative_stock boolean not null default false,
  cmpdd_loss_norm_pct numeric(8,4) not null default 0.5
);

create table if not exists public.product_templates (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  product_id bigint not null references public.production_products (id),
  batch_uom text not null default 'L',
  batch_sg numeric(8,5) not null,
  target_fat_pct numeric(8,4) not null,
  target_snf_pct numeric(8,4) not null,
  allowance_factor numeric(8,4) not null default 100.2,
  balancing_product_id bigint not null references public.production_products (id),
  is_active boolean not null default true,
  unique (dairy_unit_id, product_id)
);

create table if not exists public.product_template_ingredients (
  id bigint generated always as identity primary key,
  template_id bigint not null references public.product_templates (id) on delete cascade,
  product_id bigint not null references public.production_products (id),
  role text not null default 'free' check (role in ('balancing','free')),
  default_fat_pct numeric(8,4),
  default_snf_pct numeric(8,4),
  qty_uom text not null default 'L' check (qty_uom in ('L','kg')),
  sg_mode text not null default 'formula' check (sg_mode in ('formula','fixed')),
  fixed_sg numeric(8,5),
  snf_mode text not null default 'entered' check (snf_mode in ('entered','cream_formula')),
  sort_order int not null default 0,
  unique (template_id, product_id)
);

create table if not exists public.production_requests (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  request_no text generated always as ('REQ-' || lpad(id::text, 5, '0')) stored,
  request_date date not null,
  product_id bigint not null references public.production_products (id),
  qty_requested numeric(14,3) not null check (qty_requested > 0),
  uom text not null default 'L',
  team text not null,
  remarks text,
  status text not null default 'requested' check (status in ('requested','acknowledged','cancelled','closed')),
  requested_by bigint,
  acknowledged_by bigint,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists production_requests_unit_idx on public.production_requests (dairy_unit_id, request_date desc);

create table if not exists public.prep_charts (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  chart_no text generated always as ('PC-' || lpad(id::text, 5, '0')) stored,
  chart_date date not null,
  request_id bigint references public.production_requests (id),
  product_id bigint not null references public.production_products (id),
  template_id bigint not null references public.product_templates (id),
  batch_litres numeric(14,3) not null check (batch_litres > 0),
  batch_sg numeric(8,5) not null,
  target_fat_pct numeric(8,4) not null,
  target_snf_pct numeric(8,4) not null,
  allowance_factor numeric(8,4) not null,
  status text not null default 'draft' check (status in ('draft','submitted','approved','issued','in_production','produced','closed','cancelled')),
  version int not null default 1,
  prepared_by bigint,
  approved_by bigint,
  approved_at timestamptz,
  remarks text,
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists prep_charts_unit_idx on public.prep_charts (dairy_unit_id, chart_date desc);

create table if not exists public.prep_chart_lines (
  id bigint generated always as identity primary key,
  chart_id bigint not null references public.prep_charts (id) on delete cascade,
  product_id bigint not null references public.production_products (id),
  qty_entered numeric(14,4),
  qty_uom text not null check (qty_uom in ('L','kg')),
  fat_pct numeric(8,4) not null default 0,
  snf_pct numeric(8,4) not null default 0,
  sg numeric(8,5),
  qty_kg numeric(14,4),
  qty_l numeric(14,4),
  kg_fat numeric(14,4),
  kg_snf numeric(14,4),
  is_balancing boolean not null default false,
  remarks text,
  sort_order int not null default 0
);
create index if not exists prep_chart_lines_chart_idx on public.prep_chart_lines (chart_id);

create table if not exists public.mfg_audit_log (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null,
  doc_type text not null,
  doc_id bigint not null,
  action text not null,
  from_status text,
  to_status text,
  details jsonb,
  user_id bigint,
  user_name text,
  at timestamptz not null default now()
);
create index if not exists mfg_audit_doc_idx on public.mfg_audit_log (doc_type, doc_id);

alter table public.mfg_settings enable row level security;
alter table public.product_templates enable row level security;
alter table public.product_template_ingredients enable row level security;
alter table public.production_requests enable row level security;
alter table public.prep_charts enable row level security;
alter table public.prep_chart_lines enable row level security;
alter table public.mfg_audit_log enable row level security;

-- Seed for every dairy unit that has the Delite ledger product: settings, helper ingredients (hidden from the
-- Product Ledgers), and the Delite template (3.5 / 8.5, batch SG 1.02976, allowance 100.2, balancing = whole milk).
do $$
declare u record; v_delite bigint; v_whole bigint; v_skim bigint; v_smp bigint; v_cream bigint; v_water bigint; v_m2 bigint; v_m3 bigint; v_t bigint;
begin
  for u in select distinct dairy_unit_id from public.production_products where code = 'DELITE' loop
    insert into public.mfg_settings (dairy_unit_id) values (u.dairy_unit_id) on conflict do nothing;
    select id into v_delite from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'DELITE';
    select id into v_whole  from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'WHOLE_MILK';
    select id into v_skim   from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'SKIM_MILK';
    select id into v_smp    from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'SMP';
    select id into v_cream  from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'CREAM';
    if v_whole is null or v_skim is null or v_smp is null or v_cream is null then continue; end if;
    update public.production_products set kind = 'milk_variant' where id = v_delite and kind is null;
    update public.production_products set kind = 'ingredient' where id in (v_whole, v_skim, v_smp, v_cream) and kind is null;
    insert into public.production_products (dairy_unit_id, code, name, unit, sort_order, is_active, kind)
      select u.dairy_unit_id, x.code, x.name, x.unit, 900 + x.o, false, 'ingredient'
      from (values ('WATER','Water','L',1), ('MILK_2','Whole Milk - 2','L',2), ('MILK_3','Whole Milk - 3','L',3)) as x(code, name, unit, o)
      where not exists (select 1 from public.production_products p where p.dairy_unit_id = u.dairy_unit_id and p.code = x.code);
    select id into v_water from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'WATER';
    select id into v_m2 from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'MILK_2';
    select id into v_m3 from public.production_products where dairy_unit_id = u.dairy_unit_id and code = 'MILK_3';

    insert into public.product_templates (dairy_unit_id, product_id, batch_sg, target_fat_pct, target_snf_pct, allowance_factor, balancing_product_id)
      values (u.dairy_unit_id, v_delite, 1.02976, 3.5, 8.5, 100.2, v_whole) on conflict do nothing;
    select id into v_t from public.product_templates where dairy_unit_id = u.dairy_unit_id and product_id = v_delite;
    insert into public.product_template_ingredients (template_id, product_id, role, qty_uom, sg_mode, fixed_sg, snf_mode, sort_order) values
      (v_t, v_whole, 'balancing', 'L', 'formula', null, 'entered', 1),
      (v_t, v_skim,  'free',      'L', 'formula', null, 'entered', 2),
      (v_t, v_smp,   'free',      'kg','formula', null, 'entered', 3),
      (v_t, v_cream, 'free',      'L', 'formula', null, 'cream_formula', 4),
      (v_t, v_m2,    'free',      'L', 'formula', null, 'entered', 5),
      (v_t, v_m3,    'free',      'L', 'formula', null, 'entered', 6),
      (v_t, v_water, 'free',      'L', 'fixed',   1,    'entered', 7)
    on conflict do nothing;
  end loop;
end $$;
