-- The first product ledger design. Ledgers are now built from production_stock_lines and production_movement_types;
-- nothing in the app, views, functions or triggers reads these two tables.
-- The headings were only seed rows (20261201000100, 20261202000100). Stops if any ledger entry was ever typed.
do $$
begin
  if exists (select 1 from public.production_ledger_entries) then
    raise exception 'production_ledger_entries has rows; not dropping';
  end if;
end $$;
drop table public.production_ledger_entries;
drop table public.production_ledger_heads;
