-- Production unit: a PRODUCTION team (own login and menu), product stock ledgers and their daily entries.
do $$
declare c text;
begin
  select conname into c from pg_constraint where conrelid = 'public.teams'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%code%';
  if c is not null then execute format('alter table public.teams drop constraint %I', c); end if;
end $$;
alter table public.teams add constraint teams_code_check check (code in ('ADMIN','GATE','QC','UNLOADING','BMC','PRODUCTION'));
insert into public.teams (code, name) values ('PRODUCTION', 'Production Unit') on conflict (code) do nothing;

create table if not exists public.production_products (
  id bigint generated always as identity primary key,
  dairy_unit_id bigint not null references public.dairy_units (id),
  code text not null,
  name text not null,
  unit text not null default 'L' check (unit in ('L','Kg')),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  unique (dairy_unit_id, code)
);
create table if not exists public.production_ledger_heads (
  id bigint generated always as identity primary key,
  product_id bigint not null references public.production_products (id) on delete cascade,
  kind text not null check (kind in ('receipt','disposal')),
  name text not null,
  source text check (source in ('bmc_receipts')),
  sort_order integer not null default 0
);
create index if not exists production_ledger_heads_product_idx on public.production_ledger_heads (product_id);
create table if not exists public.production_ledger_entries (
  id bigint generated always as identity primary key,
  head_id bigint not null references public.production_ledger_heads (id) on delete cascade,
  entry_date date not null,
  qty numeric(14,3) not null,
  updated_by bigint,
  updated_at timestamptz not null default now(),
  unique (head_id, entry_date)
);
create index if not exists production_ledger_entries_date_idx on public.production_ledger_entries (entry_date);
create table if not exists public.production_ledger_openings (
  product_id bigint primary key references public.production_products (id) on delete cascade,
  as_of date not null,
  qty numeric(14,3) not null default 0
);
alter table public.production_products enable row level security;
alter table public.production_ledger_heads enable row level security;
alter table public.production_ledger_entries enable row level security;
alter table public.production_ledger_openings enable row level security;

-- Seed the ledgers of the plant's stock register for every dairy unit
do $$
declare
  seed jsonb := '[{"code":"WHOLE_MILK","name":"Whole Milk","unit":"L","sort":1,"receipts":[{"n":"RECEIPT","auto":true},{"n":"Cream","auto":false},{"n":"B. MILK","auto":false},{"n":"LAB SAMPLE","auto":false},{"n":"WATER FLUSH","auto":false},{"n":"SACHET RTN","auto":false},{"n":"Stock Verification Excess","auto":false},{"n":"Received from Other Union","auto":false}],"disposals":[{"n":"FCM"},{"n":"STD"},{"n":"SEPERATION"},{"n":"TONED MILK"},{"n":"DELITE"},{"n":"KHOA"},{"n":"LAB SAMPLE"}]},{"code":"DELITE","name":"Delite Milk","unit":"L","sort":2,"receipts":[{"n":"WHOLE MILK","auto":false},{"n":"SKIM MILK","auto":false},{"n":"CREAM","auto":false},{"n":"BUTTER RECONSTITUTION","auto":false},{"n":"HSNF","auto":false},{"n":"DELITE RECEIPT","auto":false}],"disposals":[{"n":"FILLING"},{"n":"AMBATHUR"},{"n":"APS"},{"n":"CAN MILK"}]},{"code":"FCM","name":"Full Cream Milk (FCM)","unit":"L","sort":3,"receipts":[{"n":"Whole milk","auto":false},{"n":"BUTTER RECONSTITUTION","auto":false},{"n":"CREAM","auto":false},{"n":"FCM RECEIPT","auto":false}],"disposals":[{"n":"FILLING"}]},{"code":"STD","name":"Standardised Milk (STD)","unit":"L","sort":4,"receipts":[{"n":"WHOLE MILK","auto":false},{"n":"HSNF","auto":false},{"n":"CREAM","auto":false},{"n":"BUTTER RECONSTITUTION","auto":false},{"n":"STD RECEIPT","auto":false}],"disposals":[{"n":"FILLING"},{"n":"AMBATHUR"},{"n":"APS"},{"n":"CAN MILK"}]},{"code":"SKIM_MILK","name":"Skim Milk","unit":"L","sort":5,"receipts":[{"n":"RECEIPT","auto":false},{"n":"WATER FLUSH","auto":false},{"n":"RECEIVED FROM OOTY UNION","auto":false},{"n":"RSM","auto":false},{"n":"Butter milk","auto":false},{"n":"Recevied from Viluppuram Union ( Cuddalore Account)","auto":false},{"n":"Received from KT Union","auto":false},{"n":"Received from krishnagiri Union","auto":false}],"disposals":[{"n":"POWDER PLANT"},{"n":"AMBATHUR- Sales"},{"n":"SHOLINGANALUR- Sales"},{"n":"MMC- Sales"},{"n":"AMBATHUR- TCMPF Acc"},{"n":"SHOLINGANALUR- TCMPF Acc"},{"n":"MMC- TCMPF Acc"},{"n":"HSNF"},{"n":"TONED MILK"},{"n":"Madurai Union for Conversion"},{"n":"Delite"},{"n":"Kerala (Kozhikode) -SALES"},{"n":"Namakkal Union to Erode Union"},{"n":"DTM"},{"n":"Erode union for Conversion"},{"n":"DCPP AMMPALAYAM for Conversion"},{"n":"Namakkal Union to CBE Union"}]},{"code":"GOOD_CURD","name":"Good Curd","unit":"Kg","sort":6,"receipts":[{"n":"RECEIPT","auto":false}],"disposals":[{"n":"SALEM CURD"},{"n":"MASALA BUTTER MILK"},{"n":"NKL CURD"},{"n":"LAB"}]},{"code":"TONED_MILK","name":"Toned Milk (Cup Curd)","unit":"L","sort":7,"receipts":[{"n":"WHOLE MILK","auto":false},{"n":"SKIM MILK","auto":false},{"n":"HSNF","auto":false},{"n":"T.M.RECEIPT","auto":false}],"disposals":[{"n":"APS"},{"n":"GOOD CURD"}]},{"code":"MASALA_BM","name":"Masala Butter Milk","unit":"L","sort":8,"receipts":[{"n":"RECEIPT","auto":false}],"disposals":[{"n":"SLM MARKETING"},{"n":"NKL MARKETING"},{"n":"LAB"}]},{"code":"WATER","name":"Water","unit":"L","sort":9,"receipts":[{"n":"RECEIPT","auto":false}],"disposals":[{"n":"MASALA B. MILK"},{"n":"RSM"}]},{"code":"BUTTER_MILK","name":"Butter Milk","unit":"L","sort":10,"receipts":[{"n":"RECEIPT","auto":false}],"disposals":[{"n":"MM"},{"n":"SSM"}]},{"code":"CREAM","name":"Cream","unit":"L","sort":11,"receipts":[{"n":"RECEIPT","auto":false}],"disposals":[{"n":"CONVERSION"},{"n":"FCM"},{"n":"STD"},{"n":"TO ICE CREAM PLANT"},{"n":"GREEN MAGIC PLUS"},{"n":"MM"}]},{"code":"BUTTER","name":"Butter","unit":"Kg","sort":12,"receipts":[{"n":"RECEIPT","auto":false},{"n":"PURCHASED FROM TCMPF AMBATHUR-SALEM ACCOUNT","auto":false},{"n":"PURCHASED FROM ERODE - TCMPF ACCOUNT","auto":false},{"n":"RECEIVED FROM NKL UNION ACCOUNT FOR RECONSTITUTION","auto":false},{"n":"RECEIVED FROM KIRPA RAM DAIRY (PURCHASE)-SALEM ACCOUNT","auto":false},{"n":"RECEIVED FROM DCPP, AMMAPALAYAM (PURCHASE)-SALEM ACCOUNT","auto":false},{"n":"Received from Sonai Dairy on TCMPF Account","auto":false},{"n":"Received from Madurai union on TCMPF Account","auto":false},{"n":"Received from Indapur Dairy on TCMPF Account","auto":false},{"n":"Received from K.Giri on TCMPF account","auto":false},{"n":"Received for Replacement from TCMPF","auto":false},{"n":"Received from Indapur Dairy on Salem account","auto":false},{"n":"Handling Excess","auto":false}],"disposals":[{"n":"CONVERSION"},{"n":"TCMPF  stock released"},{"n":"MARKETING"},{"n":"BUTTER MELTED AND FOR RECONSTITUTION"},{"n":"LAB SAMPLE"},{"n":"TCMPF- Sales"},{"n":"NKL UNION STOCK RELEASED"},{"n":"TCMPF REPLACEMENT"},{"n":"Madurai Union Sales"}]},{"code":"SMP","name":"SMP","unit":"Kg","sort":13,"receipts":[{"n":"RECEIPT","auto":false},{"n":"TAMIL NADU AGRI MARKETING COMMITTEE OMALUR","auto":false},{"n":"NAMAKKAL UNION RECEIPT","auto":false},{"n":"DCPP-AMMAPALAYAM PURCHASE- SALEM ACCOUNT","auto":false},{"n":"VRS FOODS LTD PURCHASE- SALEM ACCOUNT","auto":false},{"n":"Salem Union Conversion stock received from Madurai Union","auto":false},{"n":"Salem Union Conversion stock received from Erode Union","auto":false},{"n":"Salem Union Conversion stock received from DCPP, Ammapalayam","auto":false},{"n":"Received from TAMC, Olaipatty","auto":false},{"n":"Sweet Return","auto":false},{"n":"Marketing return","auto":false}],"disposals":[{"n":"MARKETING"},{"n":"RSM"},{"n":"TO ICE CREAM PLANT"},{"n":"TO SOFTY ICE CREAM MIX"},{"n":"sweet section"},{"n":"NKLUNION"},{"n":"Omalur godown"},{"n":"Olaippatty Godown-1"},{"n":"Olaippatty Godown-2"},{"n":"TCMPF SALES"},{"n":"TCMPF CONVERSION STOCK RELEASED"},{"n":"KT UNION STOCK RELEASED"},{"n":"Thoothukudi Stock released"}]},{"code":"DELITE_MKG","name":"Delite Marketing","unit":"L","sort":14,"receipts":[{"n":"RECEIPT","auto":false}],"disposals":[{"n":"SLM MARKETING"},{"n":"NKL MARKETING"},{"n":"SACHET RTN"},{"n":"TCMPF"},{"n":"Viluppuram"}]},{"code":"FCM_MKG","name":"FCM Marketing","unit":"L","sort":15,"receipts":[{"n":"RECEIPT","auto":false}],"disposals":[{"n":"SLM MARKETING"},{"n":"NKL MARKETING"},{"n":"SACHET RTN"},{"n":"VILUPPURAM"}]},{"code":"STD_MKG","name":"STD Marketing","unit":"L","sort":16,"receipts":[{"n":"RECEIPT","auto":false}],"disposals":[{"n":"SLM MARKETING"},{"n":"NKL MARKETING"},{"n":"SACHET RTN"}]},{"code":"BUTTER_RECON","name":"Butter for Reconstitution","unit":"Kg","sort":17,"receipts":[{"n":"RECEIPT","auto":false}],"disposals":[{"n":"FCM"},{"n":"STD"}]},{"code":"RSM","name":"Reconstituted Milk (RSM)","unit":"L","sort":18,"receipts":[{"n":"RECEIPT","auto":false}],"disposals":[{"n":"SSM"}]},{"code":"DTM","name":"Double Toned Milk (DTM)","unit":"L","sort":19,"receipts":[{"n":"Whole Milk","auto":false},{"n":"SSM","auto":false},{"n":"DTM RECEIPT","auto":false}],"disposals":[{"n":"Marketing"}]},{"code":"GREEN_MAGIC","name":"Green Magic Plus","unit":"L","sort":20,"receipts":[{"n":"WHOLE MILK","auto":false},{"n":"SKIM MILK","auto":false},{"n":"CREAM","auto":false},{"n":"BUTTER RECONSTITUTION","auto":false},{"n":"HSNF","auto":false},{"n":"DELITE RECEIPT","auto":false}],"disposals":[{"n":"FILLING"},{"n":"AMBATHUR"},{"n":"APS"},{"n":"CAN MILK"}]}]'::jsonb;
  u record; p jsonb; pid bigint; h jsonb; i int;
begin
  for u in select id from public.dairy_units loop
    for p in select * from jsonb_array_elements(seed) loop
      insert into public.production_products (dairy_unit_id, code, name, unit, sort_order)
      values (u.id, p->>'code', p->>'name', p->>'unit', (p->>'sort')::int)
      on conflict (dairy_unit_id, code) do nothing
      returning id into pid;
      if pid is null then continue; end if;
      i := 0;
      for h in select * from jsonb_array_elements(p->'receipts') loop
        i := i + 1;
        insert into public.production_ledger_heads (product_id, kind, name, source, sort_order)
        values (pid, 'receipt', h->>'n', case when (h->>'auto')::boolean then 'bmc_receipts' end, i);
      end loop;
      for h in select * from jsonb_array_elements(p->'disposals') loop
        i := i + 1;
        insert into public.production_ledger_heads (product_id, kind, name, sort_order)
        values (pid, 'disposal', h->>'n', i);
      end loop;
    end loop;
  end loop;
end $$;
