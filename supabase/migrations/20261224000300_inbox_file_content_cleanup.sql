-- The raw analyzer file is only kept until the tanker it belongs to has left; the values stay in qc_analyzer_results and in the QC entry.
-- The row itself (name, sha256, status, message) stays so the same file sent again is still answered "duplicate".
alter table public.inbox_files alter column content_base64 drop not null;
alter table public.inbox_files add column if not exists content_deleted_at timestamptz;
