-- What the other dairy found in each compartment (the received totals on the row are worked out from these).
alter table public.dairy_transfers add column if not exists received_cells jsonb;
