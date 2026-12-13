-- Muse NH2 — kid secret link lifecycle: expiry, pause asks, durable rate limit,
-- and audit column on house_requests created via kid token.

alter table public.person_kid_links
  add column if not exists last_used_at timestamptz,
  add column if not exists expires_at timestamptz,
  add column if not exists asks_enabled boolean not null default true;

alter table public.house_requests
  add column if not exists created_via_kid_link_person_id uuid
    references public.household_people(id) on delete set null;

create index if not exists house_requests_kid_link_rate_idx
  on public.house_requests (household_id, person_id, created_at)
  where created_by is null;

create or replace function public.create_house_request_for_kid_token(
  p_token text,
  p_kind text,
  p_summary text,
  p_starts_at timestamptz,
  p_back_by timestamptz default null,
  p_where_to text default null,
  p_amount_pence integer default null,
  p_note text default null
)
returns public.house_requests
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  _person_id uuid;
  _household_id uuid;
  _expires_at timestamptz;
  _asks_enabled boolean;
  _recent_kid_asks integer;
  _row public.house_requests;
begin
  if p_token is null or length(trim(p_token)) < 32 then
    raise exception 'Invalid link.' using errcode = '42501';
  end if;

  select l.person_id, l.household_id, l.expires_at, l.asks_enabled
  into _person_id, _household_id, _expires_at, _asks_enabled
  from public.person_kid_links l
  where l.token = p_token;

  if _person_id is null or _household_id is null then
    raise exception 'Invalid link.' using errcode = '42501';
  end if;

  if _expires_at is not null and _expires_at <= pg_catalog.now() then
    raise exception 'Invalid link.' using errcode = '42501';
  end if;

  if not _asks_enabled then
    raise exception 'Asks are paused for this link.' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.household_people p
    where p.id = _person_id
      and p.household_id = _household_id
      and p.kind = 'child'
  ) then
    raise exception 'Invalid link.' using errcode = '42501';
  end if;

  select count(*)::integer
  into _recent_kid_asks
  from public.house_requests r
  where r.household_id = _household_id
    and r.person_id = _person_id
    and r.created_by is null
    and r.created_at > pg_catalog.now() - interval '1 hour';

  if _recent_kid_asks >= 5 then
    raise exception 'Rate limit reached.' using errcode = 'P0001';
  end if;

  if p_kind not in ('go_out', 'lift', 'money') then
    raise exception 'That isn''t a supported request type.' using errcode = '22023';
  end if;

  if trim(p_summary) = '' then
    raise exception 'Please add a short summary.' using errcode = '22023';
  end if;

  if char_length(trim(p_summary)) > 120 then
    raise exception 'Summary is too long.' using errcode = '22023';
  end if;

  if p_where_to is not null and char_length(trim(p_where_to)) > 120 then
    raise exception 'That place name is too long.' using errcode = '22023';
  end if;

  if p_note is not null and char_length(trim(p_note)) > 300 then
    raise exception 'That note is too long.' using errcode = '22023';
  end if;

  if p_kind = 'go_out' and p_back_by is null then
    raise exception 'Going out needs a back-by time.' using errcode = '22023';
  end if;

  if p_kind = 'money' and p_amount_pence is null then
    raise exception 'Money requests need an amount.' using errcode = '22023';
  end if;

  if p_amount_pence is not null and (p_amount_pence <= 0 or p_amount_pence > 100000) then
    raise exception 'That amount isn''t allowed.' using errcode = '22023';
  end if;

  insert into public.house_requests (
    household_id,
    person_id,
    created_by,
    kind,
    summary,
    where_to,
    starts_at,
    back_by,
    amount_pence,
    note,
    created_via_kid_link_person_id
  )
  values (
    _household_id,
    _person_id,
    null,
    p_kind,
    trim(p_summary),
    nullif(trim(p_where_to), ''),
    p_starts_at,
    p_back_by,
    p_amount_pence,
    nullif(trim(p_note), ''),
    _person_id
  )
  returning * into _row;

  update public.person_kid_links
  set last_used_at = pg_catalog.now()
  where token = p_token;

  return _row;
end;
$$;

revoke all on function public.create_house_request_for_kid_token(
  text, text, text, timestamptz, timestamptz, text, integer, text
) from public, anon, authenticated;

grant execute on function public.create_house_request_for_kid_token(
  text, text, text, timestamptz, timestamptz, text, integer, text
) to service_role;