-- Milk and products sent from this dairy to another dairy. The admin enters what we send and, later, what the
-- other dairy reports back (their gate, weighing and QC happen at their end). The quantity sent is deducted from
-- the product's stock ledger automatically.
create table if not exists public.dairy_transfers (
  id                bigint generated always as identity primary key,
  dairy_unit_id     bigint not null references public.dairy_units (id),
  product_id        bigint not null references public.production_products (id),
  destination_id    bigint not null references public.dairy_destinations (id),
  transfer_date     date not null,
  sent_at           timestamptz,
  vehicle_number    text not null,
  driver_name       text,
  driver_phone      text,
  dc_number         text,
  seal_number       text,
  sent_qty          numeric(14,3) not null check (sent_qty > 0),
  sent_fat_pct      numeric(5,2),
  sent_snf_pct      numeric(5,2),
  status            text not null default 'in_transit' check (status in ('in_transit','received','rejected')),
  received_at       timestamptz,
  received_qty      numeric(14,3),
  received_fat_pct  numeric(5,2),
  received_snf_pct  numeric(5,2),
  received_gross_kg numeric(12,2),
  received_tare_kg  numeric(12,2),
  received_ref      text,
  remarks           text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists dairy_transfers_unit_date_idx on public.dairy_transfers (dairy_unit_id, transfer_date);
alter table public.dairy_transfers enable row level security;
revoke all on public.dairy_transfers from anon, authenticated;

-- Ledger column that fills itself from the transfers
alter table public.production_ledger_heads drop constraint if exists production_ledger_heads_source_check;
alter table public.production_ledger_heads add constraint production_ledger_heads_source_check check (source in ('bmc_receipts','transfers_out'));
insert into public.production_ledger_heads (product_id, kind, name, source, sort_order)
select p.id, 'disposal', 'TRANSFERRED TO OTHER DAIRIES', 'transfers_out',
       coalesce((select max(h.sort_order) from public.production_ledger_heads h where h.product_id = p.id), 0) + 1
from public.production_products p
where not exists (select 1 from public.production_ledger_heads h where h.product_id = p.id and h.source = 'transfers_out');
