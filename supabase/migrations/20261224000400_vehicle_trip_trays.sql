-- Marketing vehicles are loaded in trays (one tray = 12 L): the tray count is kept with each loaded product, and milk products (litres) can be loaded too.
alter table public.mfg_vehicle_trip_items add column if not exists trays integer check (trays is null or trays > 0);
alter table public.mfg_vehicle_trip_items drop constraint if exists mfg_vehicle_trip_items_uom_check;
alter table public.mfg_vehicle_trip_items add constraint mfg_vehicle_trip_items_uom_check check (uom in ('nos','kg','l'));
