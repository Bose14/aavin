-- Cup Boards: counted packing material for Toned Milk (Cup Curd), a stock product like Crates.
insert into public.production_products (dairy_unit_id, code, name, unit, kind, sort_order, is_active)
select c.dairy_unit_id, 'CUP_BOARD', 'Cup Boards', 'Nos', 'consumable', c.sort_order + 1, true
from public.production_products c
where c.code = 'CRATE' and c.kind = 'consumable'
  and not exists (select 1 from public.production_products x where x.dairy_unit_id = c.dairy_unit_id and x.code = 'CUP_BOARD');
