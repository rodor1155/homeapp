-- Muse NM7 — Ask Home request + ledger integrity (length caps, back-by ordering,
-- ledger amount bounds, single IOU row per approved money request).

create unique index if not exists house_ledger_entries_request_id_unique
  on public.house_ledger_entries (request_id)
  where request_id is not null;

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.house_ledger_entries'::regclass
      and conname = 'house_ledger_entries_amount_pence_check'
  ) then
    alter table public.house_ledger_entries
      drop constraint house_ledger_entries_amount_pence_check;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.house_ledger_entries'::regclass
      and conname = 'house_ledger_entries_amount_bounds'
  ) then
    alter table public.house_ledger_entries
      add constraint house_ledger_entries_amount_bounds
      check (amount_pence <> 0 and abs(amount_pence) <= 100000);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.house_requests'::regclass
      and conname = 'house_requests_back_by_after_starts'
  ) then
    alter table public.house_requests
      add constraint house_requests_back_by_after_starts
      check (back_by is null or back_by > starts_at);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.house_requests'::regclass
      and conname = 'house_requests_summary_len'
  ) then
    alter table public.house_requests
      add constraint house_requests_summary_len
      check (char_length(trim(summary)) between 1 and 120);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.house_requests'::regclass
      and conname = 'house_requests_where_to_len'
  ) then
    alter table public.house_requests
      add constraint house_requests_where_to_len
      check (where_to is null or char_length(where_to) <= 120);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.house_requests'::regclass
      and conname = 'house_requests_note_len'
  ) then
    alter table public.house_requests
      add constraint house_requests_note_len
      check (note is null or char_length(note) <= 300);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.house_requests'::regclass
      and conname = 'house_requests_decision_note_len'
  ) then
    alter table public.house_requests
      add constraint house_requests_decision_note_len
      check (decision_note is null or char_length(decision_note) <= 300);
  end if;
end $$;