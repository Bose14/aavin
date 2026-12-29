-- A process is now part of the product it makes: what goes into it is set on the product, so Process Entry needs no
-- list of its own. Additive only: two columns and one index on mfg_process_types.
alter table public.mfg_process_types add column if not exists product_id bigint references public.production_products (id);
alter table public.mfg_process_types add column if not exists input_ids bigint[] not null default '{}';
create unique index if not exists mfg_process_types_product_idx on public.mfg_process_types (dairy_unit_id, product_id) where product_id is not null;
