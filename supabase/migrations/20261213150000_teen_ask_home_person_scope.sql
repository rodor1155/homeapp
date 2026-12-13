-- Muse NH1 — teen Ask Home: scope SELECT on house_requests / house_ledger_entries
-- to the teen's own household_people row, and bind create_house_request person_id.

-- ---------------------------------------------------------------------------
-- private.is_household_adult — owner/member, not teen
-- ---------------------------------------------------------------------------

create or replace function private.is_household_adult(p_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'member')
  );
$$;

revoke all on function private.is_household_adult(uuid) from public;
grant execute on function private.is_household_adult(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RLS: adults see the household; teens only rows for their linked person
-- ---------------------------------------------------------------------------

alter policy house_requests_select on public.house_requests
  using (
    private.is_household_adult(household_id)
    or (
      private.is_household_member(household_id)
      and exists (
        select 1
        from public.household_people p
        where p.id = house_requests.person_id
          and p.household_id = house_requests.household_id
          and p.user_id = (select auth.uid())
      )
    )
  );

alter policy house_ledger_entries_select on public.house_ledger_entries
  using (
    private.is_household_adult(household_id)
    or (
      private.is_household_member(household_id)
      and exists (
        select 1
        from public.household_people p
        where p.id = house_ledger_entries.person_id
          and p.household_id = house_ledger_entries.household_id
          and p.user_id = (select auth.uid())
      )
    )
  );

-- ---------------------------------------------------------------------------
-- public.create_house_request — teens may only file for their own person row
-- ---------------------------------------------------------------------------

create or replace function public.create_house_request(
  p_household_id uuid,
  p_person_id uuid,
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
  _uid uuid := auth.uid();
  _row public.house_requests;
  _caller_is_teen boolean;
begin
  if _uid is null then
    raise exception 'You are not signed in.' using errcode = '42501';
  end if;

  if p_kind not in ('go_out', 'lift', 'money') then
    raise exception 'That isn''t a supported request type.' using errcode = '22023';
  end if;

  if trim(p_summary) = '' then
    raise exception 'Please add a short summary.' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.household_people p
    where p.id = p_person_id
      and p.household_id = p_household_id
  ) then
    raise exception 'That person isn''t in your household.'
      using errcode = '42501';
  end if;

  if not (
    exists (
      select 1
      from public.household_members m
      where m.household_id = p_household_id
        and m.user_id = _uid
    )
    or exists (
      select 1
      from public.household_people p
      where p.id = p_person_id
        and p.household_id = p_household_id
        and p.user_id = _uid
    )
  ) then
    raise exception 'You can''t send a request for that person.'
      using errcode = '42501';
  end if;

  _caller_is_teen := exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = _uid
      and m.role = 'teen'
  );

  if _caller_is_teen and not exists (
    select 1
    from public.household_people p
    where p.id = p_person_id
      and p.household_id = p_household_id
      and p.user_id = _uid
  ) then
    raise exception 'You can''t send a request for that person.'
      using errcode = '42501';
  end if;

  -- Paywall: paid household, or the caller is a teen (temporary — lets Ross
  -- trial Ask Home on a free household; price adult-initiated requests later).
  if not _caller_is_teen and not private.household_has_paid_plan(p_household_id) then
    raise exception 'plan_required' using errcode = '42501';
  end if;

  if p_kind = 'go_out' and p_back_by is null then
    raise exception 'Going out needs a back-by time.' using errcode = '22023';
  end if;

  if p_kind = 'money' and p_amount_pence is null then
    raise exception 'Money requests need an amount.' using errcode = '22023';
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
    p_household_id,
    p_person_id,
    _uid,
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