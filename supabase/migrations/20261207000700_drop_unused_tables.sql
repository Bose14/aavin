-- Superseded by portal_milk_details / portal_milk_shifts; nothing in the app, views or functions reads them.
-- milk_entries is NOT dropped: v_bmc_stock, its guard trigger and dispatch_to_tanker still use it.
drop table if exists public.portal_milk_history;
drop table if exists public.portal_milk_collections;
drop table if exists public.correction_requests;
