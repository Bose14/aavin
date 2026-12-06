-- Milk Ack view: route = the trip's route, else the first BMC loaded on the tanker (the BMC master's route is empty);
-- destination = the trip's/tanker's destination, else this dairy's own destination.
DO $$
DECLARE d text;
BEGIN
  d := pg_get_viewdef('v_milk_ack'::regclass, true);
  d := replace(d, 'COALESCE(k.route_name, b.route_name) AS route_name',
    'COALESCE(NULLIF(t.route_name, ''''), (SELECT b2.name FROM trip_loadings l2 JOIN bmcs b2 ON b2.id = l2.bmc_id WHERE l2.trip_id = t.id AND b2.kind <> ''CC'' ORDER BY l2.id LIMIT 1)) AS route_name');
  d := replace(d, 'COALESCE(du.short_code, du.name) AS dest',
    'COALESCE((SELECT x.code FROM dairy_destinations x WHERE x.id = COALESCE(t.destination_id, k.destination_id)), (SELECT x.code FROM dairy_destinations x WHERE x.dairy_unit_id = du.id AND x.is_active AND lower(x.name) LIKE ''%'' || lower(du.name) || ''%'' ORDER BY x.sort_order LIMIT 1), COALESCE(du.short_code, du.name)) AS dest');
  EXECUTE 'CREATE OR REPLACE VIEW v_milk_ack AS ' || d;
END $$;
