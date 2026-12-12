-- Ask Home — kid secret-link token can create a house_request for their own
-- child person row. No session; service_role calls this from the app server only.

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
  _row public.house_requests;
begin
  if p_token is null or length(trim(p_token)) < 32 then
    raise exception 'Invalid link.' using errcode = '42501';
  end if;

  select l.person_id, l.household_id
  into _person_id, _household_id
  from public.person_kid_links l
  where l.token = p_token;

  if _person_id is null or _household_id is null then
    raise exception 'Invalid link.' using errcode = '42501';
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
    note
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
    nullif(trim(p_note), '')
  )
  returning * into _row;

  return _row;
end;
$$;

revoke all on function public.create_house_request_for_kid_token(
  text, text, text, timestamptz, timestamptz, text, integer, text
) from public, anon, authenticated;

grant execute on function public.create_house_request_for_kid_token(
  text, text, text, timestamptz, timestamptz, text, integer, text
) to service_role;