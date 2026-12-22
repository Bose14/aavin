-- Weighing indicator (RS232) connection, set once per dairy unit in Admin and used by every PC that does weighments.
create table if not exists public.scale_settings (
  dairy_unit_id bigint primary key references public.dairy_units(id),
  enabled boolean not null default true,
  baud_rate integer not null default 9600 check (baud_rate between 300 and 921600),
  data_bits integer not null default 8 check (data_bits in (7, 8)),
  stop_bits integer not null default 1 check (stop_bits in (1, 2)),
  parity text not null default 'none' check (parity in ('none', 'even', 'odd')),
  flow_control text not null default 'none' check (flow_control in ('none', 'hardware')),
  weight_pick integer not null default 1 check (weight_pick between 1 and 4),
  reverse_digits boolean not null default false,
  usb_vendor_id integer,
  usb_product_id integer,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.scale_settings enable row level security;
