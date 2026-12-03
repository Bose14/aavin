-- Production stock: every movement is one line (type, party, quantity) with a full audit trail.
-- Replaces the per-product, per-party columns of the old register. Balances are always derived from the lines.
create table if not exists public.production_parties (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  name text not null,
  kind text not null default 'other' check (kind in ('union','dairy','customer','godown','plant','other')),
  is_active boolean not null default true,
  created_by bigint,
  created_at timestamptz not null default now()
);
create unique index if not exists production_parties_name_uq on public.production_parties (dairy_unit_id, lower(name));

create table if not exists public.production_movement_types (
  code text primary key,
  direction text not null check (direction in ('in','out')),
  label text not null,
  needs_party boolean not null default false,
  needs_remark boolean not null default false,
  is_auto boolean not null default false,
  sort_order int not null
);
insert into public.production_movement_types (code, direction, label, needs_party, needs_remark, is_auto, sort_order) values
  ('BMC_RECEIPT',    'in',  'Milk received from BMCs (acknowledged)', false, false, true,  1),
  ('PRODUCTION_IN',  'in',  'Production output',                      false, false, false, 2),
  ('PURCHASE',       'in',  'Purchase',                               true,  false, false, 3),
  ('TRANSFER_IN',    'in',  'Received from union / dairy',            true,  false, false, 4),
  ('RETURN_IN',      'in',  'Return (sachet / marketing / sweet)',    false, false, false, 5),
  ('EXCESS',         'in',  'Excess (handling / stock verification)', false, true,  false, 6),
  ('SALE',           'out', 'Sale / dispatch',                        true,  false, false, 20),
  ('TRANSFER_OUT',   'out', 'Transfer to union / dairy',              true,  false, false, 21),
  ('DAIRY_TRANSFER', 'out', 'Dairy to Dairy dispatch (automatic)',    false, false, true,  22),
  ('CONVERSION',     'out', 'Conversion / reconstitution',            false, false, false, 23),
  ('PRODUCTION_OUT', 'out', 'Used in production',                     false, false, false, 24),
  ('LAB_SAMPLE',     'out', 'Lab sample',                             false, false, false, 25),
  ('WASTAGE',        'out', 'Wastage / spoilage',                     false, true,  false, 26),
  ('SHORTAGE',       'out', 'Shortage (stock verification)',          false, true,  false, 27)
on conflict (code) do nothing;

create table if not exists public.production_stock_lines (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  product_id bigint not null references public.production_products (id),
  entry_date date not null,
  type_code text not null references public.production_movement_types (code),
  qty numeric(14,3) not null check (qty > 0),
  party_id bigint references public.production_parties (id),
  account text check (account in ('TCMPF','SALEM','CUDDALORE','OTHER')),
  reference text,
  remark text,
  status text not null default 'active' check (status in ('active','void')),
  void_reason text,
  voided_by bigint,
  voided_at timestamptz,
  created_by bigint,
  created_at timestamptz not null default now(),
  updated_by bigint,
  updated_at timestamptz not null default now()
);
create index if not exists production_stock_lines_pd_idx on public.production_stock_lines (product_id, entry_date) where status = 'active';
create index if not exists production_stock_lines_party_idx on public.production_stock_lines (party_id);

create table if not exists public.production_audit_log (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null,
  line_id bigint references public.production_stock_lines (id),
  action text not null check (action in ('create','edit','void')),
  old_values jsonb,
  new_values jsonb,
  reason text,
  user_id bigint,
  at timestamptz not null default now()
);
create index if not exists production_audit_log_unit_idx on public.production_audit_log (dairy_unit_id, at desc);

alter table public.production_parties enable row level security;
alter table public.production_movement_types enable row level security;
alter table public.production_stock_lines enable row level security;
alter table public.production_audit_log enable row level security;
