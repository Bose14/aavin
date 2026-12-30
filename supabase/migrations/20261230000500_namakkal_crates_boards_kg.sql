-- Namakkal weighs its Crates and Cup Boards, so the stock products are kept in KG (they were counted in Nos).
-- Only while nothing has been posted for them: the unit of a product with stock rows must not change.
update public.production_products p set unit = 'Kg'
where p.dairy_unit_id = 6 and p.code in ('CRATE', 'CUP_BOARD') and p.unit = 'Nos'
  and not exists (select 1 from public.mfg_stock_ledger s where s.product_id = p.id);
