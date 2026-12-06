-- Manufacturing, phase 2: stock ledger (quantity, fat, SNF), issue slip, production batch, lab test, atomic posting.
alter table public.mfg_settings add column if not exists deviation_tolerance_kg numeric(10,3) not null default 0.5;

-- Every movement carries all three numbers, signed. Balances are always SUMs; posted rows are never edited (reversal entries).
create table if not exists public.mfg_stock_ledger (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  entry_date date not null,
  product_id bigint not null references public.production_products (id),
  qty_kg numeric(16,4) not null,
  kg_fat numeric(16,4) not null,
  kg_snf numeric(16,4) not null,
  qty_l numeric(16,4),
  movement_type text not null,
  doc_type text,
  doc_id bigint,
  location text not null default 'ND Plant',
  owner text not null default 'ND',
  note text,
  created_by bigint,
  created_at timestamptz not null default now()
);
create index if not exists mfg_stock_ledger_idx on public.mfg_stock_ledger (dairy_unit_id, product_id, entry_date);
create index if not exists mfg_stock_ledger_doc_idx on public.mfg_stock_ledger (doc_type, doc_id);

create or replace view public.v_mfg_stock with (security_invoker = true) as
  select dairy_unit_id, product_id, location, owner,
         sum(qty_kg) as qty_kg, sum(kg_fat) as kg_fat, sum(kg_snf) as kg_snf, sum(coalesce(qty_l, 0)) as qty_l
  from public.mfg_stock_ledger group by dairy_unit_id, product_id, location, owner;

create table if not exists public.mfg_chart_issues (
  id bigint generated always as identity primary key,
  chart_id bigint not null unique references public.prep_charts (id),
  slip_no text generated always as ('IS-' || lpad(id::text, 5, '0')) stored,
  issued_by bigint,
  issued_at timestamptz not null default now(),
  remarks text,
  acknowledged_by bigint,
  acknowledged_at timestamptz
);

create table if not exists public.production_batches (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  batch_no text generated always as ('PB-' || lpad(id::text, 5, '0')) stored,
  chart_id bigint not null unique references public.prep_charts (id),
  product_id bigint not null references public.production_products (id),
  team text,
  started_at timestamptz,
  ended_at timestamptz,
  remarks text,
  status text not null default 'open' check (status in ('open','confirmed')),
  in_kg numeric(16,4), in_kg_fat numeric(16,4), in_kg_snf numeric(16,4),
  out_kg numeric(16,4), out_l numeric(16,4), out_fat_pct numeric(8,4), out_snf_pct numeric(8,4),
  out_kg_fat numeric(16,4), out_kg_snf numeric(16,4), out_source text,
  sample_l numeric(14,4),
  loss_fat numeric(16,4), loss_snf numeric(16,4), loss_fat_pct numeric(10,4), loss_snf_pct numeric(10,4), norm_pct numeric(8,4),
  confirmed_by bigint, confirmed_at timestamptz,
  created_by bigint,
  created_at timestamptz not null default now()
);
create index if not exists production_batches_unit_idx on public.production_batches (dairy_unit_id, created_at desc);

create table if not exists public.production_batch_lines (
  id bigint generated always as identity primary key,
  batch_id bigint not null references public.production_batches (id) on delete cascade,
  product_id bigint not null references public.production_products (id),
  qty_uom text not null check (qty_uom in ('L','kg')),
  is_balancing boolean not null default false,
  chart_kg numeric(16,4), chart_l numeric(16,4),
  actual_entered numeric(16,4),
  fat_pct numeric(8,4) not null default 0,
  snf_pct numeric(8,4) not null default 0,
  sg numeric(8,5),
  actual_kg numeric(16,4), actual_l numeric(16,4), kg_fat numeric(16,4), kg_snf numeric(16,4),
  deviation_kg numeric(16,4),
  reason text,
  sort_order int not null default 0
);
create index if not exists production_batch_lines_idx on public.production_batch_lines (batch_id);

create table if not exists public.lab_tests (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  stage text not null check (stage in ('pre','post')),
  batch_id bigint references public.production_batches (id),
  product_id bigint references public.production_products (id),
  fat_pct numeric(8,4) not null,
  snf_pct numeric(8,4) not null,
  sample_qty_l numeric(14,4) not null default 0,
  tested_at timestamptz not null default now(),
  tested_by bigint,
  created_at timestamptz not null default now()
);
create index if not exists lab_tests_batch_idx on public.lab_tests (batch_id, stage);

alter table public.mfg_stock_ledger enable row level security;
alter table public.mfg_chart_issues enable row level security;
alter table public.production_batches enable row level security;
alter table public.production_batch_lines enable row level security;
alter table public.lab_tests enable row level security;

-- One transaction: stock rows, the old quantity-only ledger lines, batch totals and statuses. Idempotent per batch.
create or replace function public.mfg_post_batch(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_unit bigint := (p ->> 'dairy_unit_id')::bigint;
  v_batch bigint := (p ->> 'batch_id')::bigint;
  v_user bigint := nullif(p ->> 'user_id', '')::bigint;
  v_date date := (p ->> 'date')::date;
  b record; r jsonb; v_allow boolean; v_bal numeric; v_name text; v_chart bigint;
begin
  select * into b from public.production_batches where id = v_batch and dairy_unit_id = v_unit for update;
  if not found then raise exception 'Batch not found' using errcode = 'P0001'; end if;
  if b.status = 'confirmed' then return v_batch; end if;
  v_chart := b.chart_id;
  select coalesce(allow_negative_stock, false) into v_allow from public.mfg_settings where dairy_unit_id = v_unit;

  if not coalesce(v_allow, false) then
    for r in select * from jsonb_array_elements(p -> 'ledger') loop
      if (r ->> 'qty_kg')::numeric < 0 then
        select coalesce(sum(qty_kg), 0) into v_bal from public.mfg_stock_ledger where dairy_unit_id = v_unit and product_id = (r ->> 'product_id')::bigint;
        if v_bal + (r ->> 'qty_kg')::numeric < -0.001 then
          select name into v_name from public.production_products where id = (r ->> 'product_id')::bigint;
          raise exception 'Not enough % in stock (% KG available, % KG needed)', v_name, round(v_bal, 1), round(-(r ->> 'qty_kg')::numeric, 1) using errcode = 'P0001';
        end if;
      end if;
    end loop;
  end if;

  for r in select * from jsonb_array_elements(p -> 'ledger') loop
    insert into public.mfg_stock_ledger (dairy_unit_id, entry_date, product_id, qty_kg, kg_fat, kg_snf, qty_l, movement_type, doc_type, doc_id, note, created_by)
    values (v_unit, v_date, (r ->> 'product_id')::bigint, (r ->> 'qty_kg')::numeric, (r ->> 'kg_fat')::numeric, (r ->> 'kg_snf')::numeric,
            nullif(r ->> 'qty_l', '')::numeric, r ->> 'movement_type', 'batch', v_batch, r ->> 'note', v_user);
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p -> 'old_lines', '[]'::jsonb)) loop
    insert into public.production_stock_lines (dairy_unit_id, product_id, entry_date, type_code, qty, reference, remark, created_by, updated_by)
    values (v_unit, (r ->> 'product_id')::bigint, v_date, r ->> 'type_code', (r ->> 'qty')::numeric, r ->> 'reference', r ->> 'remark', v_user, v_user);
  end loop;

  update public.production_batches set
    status = 'confirmed', confirmed_by = v_user, confirmed_at = now(),
    in_kg = (p -> 'batch' ->> 'in_kg')::numeric, in_kg_fat = (p -> 'batch' ->> 'in_kg_fat')::numeric, in_kg_snf = (p -> 'batch' ->> 'in_kg_snf')::numeric,
    out_kg = (p -> 'batch' ->> 'out_kg')::numeric, out_l = (p -> 'batch' ->> 'out_l')::numeric,
    out_fat_pct = (p -> 'batch' ->> 'out_fat_pct')::numeric, out_snf_pct = (p -> 'batch' ->> 'out_snf_pct')::numeric,
    out_kg_fat = (p -> 'batch' ->> 'out_kg_fat')::numeric, out_kg_snf = (p -> 'batch' ->> 'out_kg_snf')::numeric, out_source = p -> 'batch' ->> 'out_source',
    sample_l = (p -> 'batch' ->> 'sample_l')::numeric,
    loss_fat = (p -> 'batch' ->> 'loss_fat')::numeric, loss_snf = (p -> 'batch' ->> 'loss_snf')::numeric,
    loss_fat_pct = (p -> 'batch' ->> 'loss_fat_pct')::numeric, loss_snf_pct = (p -> 'batch' ->> 'loss_snf_pct')::numeric,
    norm_pct = (p -> 'batch' ->> 'norm_pct')::numeric, ended_at = coalesce(ended_at, now())
  where id = v_batch;
  update public.prep_charts set status = 'produced', version = version + 1, updated_at = now() where id = v_chart;
  insert into public.mfg_audit_log (dairy_unit_id, doc_type, doc_id, action, from_status, to_status, user_id, user_name, details)
    values (v_unit, 'batch', v_batch, 'confirm', 'open', 'confirmed', v_user, p ->> 'user_name', p -> 'batch');
  return v_batch;
end $$;
revoke all on function public.mfg_post_batch(jsonb) from public, anon, authenticated;
