-- A tanker sample is named "<DC>-<cell>" (13251-FC): keep the DC and the cell read from the name so a trip can find its samples.
alter table public.qc_analyzer_results add column if not exists dc_number text;
alter table public.qc_analyzer_results add column if not exists dc_key text;
alter table public.qc_analyzer_results add column if not exists cell text;
create index if not exists qc_analyzer_results_dc_key_idx on public.qc_analyzer_results (dairy_unit_id, dc_key) where dc_key is not null;

-- samples already received: read the name the same way the server does (TANKER profile only; RC = rear = BC)
update public.qc_analyzer_results r
set dc_number = upper(x.m[1]),
    dc_key = regexp_replace(regexp_replace(upper(x.m[1]), '[^A-Z0-9]', '', 'g'), '^0+(?=.)', ''),
    cell = case upper(x.m[2]) when 'RC' then 'BC' else upper(x.m[2]) end
from (select id, regexp_match(sample_number, '^\s*([A-Za-z0-9]*[0-9][A-Za-z0-9]*?)\s*[-_./ ]*\s*(FC|MC|BC|RC)\s*$', 'i') as m from public.qc_analyzer_results where profile_name ilike '%tanker%') x
where r.id = x.id and x.m is not null;
