-- WEIGHSoft-style settings: frame characters, consistency count, receive timeout, DTR / RTS.
alter table public.scale_settings add column if not exists start_char text not null default '' check (length(start_char) <= 12);
alter table public.scale_settings add column if not exists end_char text not null default '\r' check (length(end_char) <= 12);
alter table public.scale_settings add column if not exists consistency_count integer not null default 5 check (consistency_count between 1 and 1000);
alter table public.scale_settings add column if not exists receive_timeout_s integer not null default 0 check (receive_timeout_s between 0 and 3600);
alter table public.scale_settings add column if not exists dtr boolean not null default true;
alter table public.scale_settings add column if not exists rts boolean not null default false;
