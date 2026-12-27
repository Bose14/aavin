-- The employee attendance register was removed from the app. It held no rows when this was run.
alter table public.mfg_register_entries
  drop constraint mfg_register_entries_register_check,
  add constraint mfg_register_entries_register_check
    check (register in ('consumables', 'crates'));
