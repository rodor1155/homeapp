-- Muse low hygiene: pin search_path on service-role account-deletion definer RPCs.

create or replace function public.remove_account_deletion_sole_memberships(
  p_user_id uuid,
  p_sole_household_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
  member_count int;
begin
  if p_user_id is null then
    raise exception 'user_id required';
  end if;

  perform 1
  from public.household_members
  where user_id = p_user_id
  for update;

  foreach hid in array coalesce(p_sole_household_ids, '{}'::uuid[])
  loop
    if not exists (
      select 1
      from public.household_members
      where user_id = p_user_id and household_id = hid
    ) then
      continue;
    end if;

    select count(*)::int into member_count
    from public.household_members
    where household_id = hid;

    if member_count <> 1 then
      raise exception
        'household % is no longer sole-member; abort account deletion',
        hid;
    end if;

    delete from public.household_members
    where user_id = p_user_id and household_id = hid;
  end loop;
end;
$$;

create or replace function public.recheck_account_deletion_shared_memberships(
  p_user_id uuid,
  p_expected_shared_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actual uuid[];
  expected uuid[];
  hid uuid;
begin
  if p_user_id is null then
    raise exception 'user_id required';
  end if;

  expected := coalesce(p_expected_shared_ids, '{}'::uuid[]);

  select coalesce(array_agg(household_id order by household_id), '{}'::uuid[])
  into actual
  from public.household_members
  where user_id = p_user_id;

  if actual is distinct from expected then
    raise exception
      'membership changed during account deletion; abort before auth user delete';
  end if;

  foreach hid in array expected
  loop
    if (select count(*) from public.household_members where household_id = hid) < 2 then
      raise exception
        'shared household % no longer has other members; abort account deletion',
        hid;
    end if;
  end loop;
end;
$$;