-- Muse NM9 — IOU ledger balances via SQL aggregate RPCs (no unbounded row reads).

-- ---------------------------------------------------------------------------
-- public.person_ledger_balance — one person; adults, own-teen, or service_role
-- ---------------------------------------------------------------------------

create or replace function public.person_ledger_balance(
  p_household_id uuid,
  p_person_id uuid
)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _total integer;
  _is_service boolean;
begin
  _is_service := coalesce(
    (select auth.jwt() ->> 'role') = 'service_role',
    false
  );

  if not _is_service and auth.uid() is null then
    raise exception 'You are not signed in.' using errcode = '42501';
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

  if not _is_service then
    if not private.is_household_member(p_household_id) then
      raise exception 'You are not a member of that household.'
        using errcode = '42501';
    end if;

    if not (
      private.is_household_adult(p_household_id)
      or exists (
        select 1
        from public.household_people p
        where p.id = p_person_id
          and p.household_id = p_household_id
          and p.user_id = (select auth.uid())
      )
    ) then
      raise exception 'You can''t view that person''s ledger.'
        using errcode = '42501';
    end if;
  end if;

  select coalesce(sum(l.amount_pence), 0)::integer
  into _total
  from public.house_ledger_entries l
  where l.household_id = p_household_id
    and l.person_id = p_person_id;

  return _total;
end;
$$;

revoke all on function public.person_ledger_balance(uuid, uuid) from public, anon;
grant execute on function public.person_ledger_balance(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- public.household_ledger_balances — all people for adults; own row for teens
-- ---------------------------------------------------------------------------

create or replace function public.household_ledger_balances(p_household_id uuid)
returns table (
  person_id uuid,
  balance_pence integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'You are not signed in.' using errcode = '42501';
  end if;

  if not private.is_household_member(p_household_id) then
    raise exception 'You are not a member of that household.'
      using errcode = '42501';
  end if;

  if private.is_household_adult(p_household_id) then
    return query
    select
      p.id,
      coalesce(sum(l.amount_pence), 0)::integer
    from public.household_people p
    left join public.house_ledger_entries l
      on l.household_id = p.household_id
      and l.person_id = p.id
    where p.household_id = p_household_id
    group by p.id, p.sort_order
    order by p.sort_order asc, p.id;
  else
    return query
    select
      p.id,
      coalesce(sum(l.amount_pence), 0)::integer
    from public.household_people p
    left join public.house_ledger_entries l
      on l.household_id = p.household_id
      and l.person_id = p.id
    where p.household_id = p_household_id
      and p.user_id = (select auth.uid())
    group by p.id;
  end if;
end;
$$;

revoke all on function public.household_ledger_balances(uuid) from public, anon;
grant execute on function public.household_ledger_balances(uuid) to authenticated;

comment on function public.person_ledger_balance(uuid, uuid) is
  'SQL sum of house_ledger_entries.amount_pence for one person (positive = they owe the household).';

comment on function public.household_ledger_balances(uuid) is
  'Per-person IOU balances for a household; teens receive only their own row.';