-- Update default SNF% limit range to 7.00 - 9.50%
alter table if exists public.zone_settings
  alter column snf_min set default 7.00,
  alter column snf_max set default 9.50;

-- Update existing records where values were at previous defaults or null
update public.zone_settings
set snf_min = 7.00
where snf_min is null or snf_min = 8.00;

update public.zone_settings
set snf_max = 9.50
where snf_max is null or snf_max = 9.00;
