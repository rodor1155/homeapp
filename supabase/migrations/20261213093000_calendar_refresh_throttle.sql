-- Durable daily cap on inbound ICS upstream fetches per household.
--
-- Manual Refresh and save-with-sync call public.consume_calendar_refresh()
-- through the admin client before readCalendarFeed(). The cron job does not —
-- it already batches globally. Days are UTC.
--
-- Access: service_role only, same pattern as public.consume_mot_lookup().

create table if not exists public.calendar_refresh_daily_usage (
  usage_day date not null,
  household_id uuid not null references public.households (id) on delete cascade,
  refresh_count integer not null default 0 check (refresh_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (usage_day, household_id)
);

comment on table public.calendar_refresh_daily_usage is
  'Per-household daily inbound ICS refresh counters. service_role only; written by public.consume_calendar_refresh().';

alter table public.calendar_refresh_daily_usage enable row level security;
revoke all on public.calendar_refresh_daily_usage from anon, authenticated;
grant all on public.calendar_refresh_daily_usage to service_role;

-- Returns 'ok' (and counts the refresh), or 'limit' (and counts nothing).
create or replace function public.consume_calendar_refresh(
  p_household_id uuid,
  p_daily_limit integer
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_count integer;
begin
  if p_household_id is null or p_daily_limit is null or p_daily_limit < 1 then
    raise exception 'consume_calendar_refresh: bad arguments';
  end if;

  insert into public.calendar_refresh_daily_usage (usage_day, household_id, refresh_count)
  values (v_day, p_household_id, 0)
  on conflict (usage_day, household_id) do nothing;

  select refresh_count into v_count
  from public.calendar_refresh_daily_usage
  where usage_day = v_day and household_id = p_household_id
  for update;

  if v_count >= p_daily_limit then
    return 'limit';
  end if;

  update public.calendar_refresh_daily_usage
  set refresh_count = refresh_count + 1, updated_at = now()
  where usage_day = v_day and household_id = p_household_id;

  delete from public.calendar_refresh_daily_usage
  where usage_day < v_day - 31;

  return 'ok';
end;
$$;

revoke all on function public.consume_calendar_refresh(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_calendar_refresh(uuid, integer) to service_role;