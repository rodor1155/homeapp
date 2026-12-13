-- Durable daily cap for /api/home-map tile stitches (cache misses only).
--
-- Burst throttling lives in lib/rate-limit.ts per isolate; this table holds
-- per-user and app-wide (subject '*') stitch counts for UTC days so a cold
-- start cannot reset the OSM proxy budget.

create table if not exists public.home_map_stitch_daily_usage (
  usage_day date not null,
  subject text not null,
  stitch_count integer not null default 0 check (stitch_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (usage_day, subject)
);

comment on table public.home_map_stitch_daily_usage is
  'Per-user and global (subject = ''*'') daily home-map stitch counters. service_role only; written by public.consume_home_map_stitch().';

alter table public.home_map_stitch_daily_usage enable row level security;
revoke all on public.home_map_stitch_daily_usage from anon, authenticated;
grant all on public.home_map_stitch_daily_usage to service_role;

create or replace function public.consume_home_map_stitch(
  p_user_id uuid,
  p_user_limit integer,
  p_global_limit integer
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_subject text;
  v_global integer;
  v_user integer;
begin
  if p_user_limit is null or p_global_limit is null
     or p_user_limit < 1 or p_global_limit < 1 then
    raise exception 'consume_home_map_stitch: bad limits';
  end if;

  if p_user_id is not null then
    v_subject := p_user_id::text;
    insert into public.home_map_stitch_daily_usage (usage_day, subject, stitch_count)
    values (v_day, '*', 0), (v_day, v_subject, 0)
    on conflict (usage_day, subject) do nothing;
  else
    insert into public.home_map_stitch_daily_usage (usage_day, subject, stitch_count)
    values (v_day, '*', 0)
    on conflict (usage_day, subject) do nothing;
  end if;

  select stitch_count into v_global
  from public.home_map_stitch_daily_usage
  where usage_day = v_day and subject = '*'
  for update;

  if p_user_id is not null then
    select stitch_count into v_user
    from public.home_map_stitch_daily_usage
    where usage_day = v_day and subject = v_subject
    for update;

    if v_user >= p_user_limit then
      return 'user_limit';
    end if;
  end if;

  if v_global >= p_global_limit then
    return 'global_limit';
  end if;

  update public.home_map_stitch_daily_usage
  set stitch_count = stitch_count + 1, updated_at = now()
  where usage_day = v_day and subject = '*';

  if p_user_id is not null then
    update public.home_map_stitch_daily_usage
    set stitch_count = stitch_count + 1, updated_at = now()
    where usage_day = v_day and subject = p_user_id::text;
  end if;

  delete from public.home_map_stitch_daily_usage
  where usage_day < v_day - 31;

  return 'ok';
end;
$$;

revoke all on function public.consume_home_map_stitch(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_home_map_stitch(uuid, integer, integer) to service_role;