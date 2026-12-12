-- H14: invite acceptance must use a confirmed auth.users email, not the JWT
-- email claim alone (which can be present before confirmation).

create or replace function private.caller_verified_email()
returns text
language sql
stable
security definer
set search_path = public, auth
as $$
  select lower(nullif(trim(u.email), ''))
  from auth.users u
  where u.id = (select auth.uid())
    and u.email_confirmed_at is not null;
$$;

revoke all on function private.caller_verified_email() from public, anon, authenticated;

-- Pending invites addressed to the caller's confirmed email only.
create or replace function public.pending_invites_for_me()
returns table (
  invite_id uuid,
  household_id uuid,
  household_name text,
  invited_by_email text,
  created_at timestamptz
)
language sql
security definer
stable
set search_path = public, auth
as $$
  select i.id, i.household_id, h.name, u.email::text, i.created_at
  from public.household_invites i
  join public.households h on h.id = i.household_id
  left join auth.users u on u.id = i.invited_by
  where i.status = 'pending'
    and private.caller_verified_email() is not null
    and lower(i.email) = private.caller_verified_email()
  order by i.created_at;
$$;

create or replace function public.accept_household_invite(p_invite_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  _user_id uuid := (select auth.uid());
  _email text := private.caller_verified_email();
  _invite public.household_invites;
begin
  if _user_id is null then
    raise exception 'You need to be signed in to accept an invitation.';
  end if;

  if _email is null then
    raise exception 'Confirm your email address before accepting an invitation. Check your inbox for the confirmation link, then sign in again.';
  end if;

  select * into _invite
  from public.household_invites
  where id = p_invite_id;

  if not found then
    raise exception 'That invitation could not be found.';
  end if;

  if _invite.status <> 'pending' then
    raise exception 'That invitation has already been used.';
  end if;

  if _invite.email is null or lower(_invite.email) <> _email then
    raise exception 'That invitation was sent to a different email address.';
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (_invite.household_id, _user_id, 'member')
  on conflict (household_id, user_id) do nothing;

  perform private.leave_empty_household_if_applicable(_user_id, _invite.household_id);

  update public.household_invites
  set status = 'accepted',
      accepted_by = _user_id,
      accepted_at = now()
  where id = _invite.id;

  return _invite.household_id;
end;
$$;

create or replace function public.decline_household_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  _email text := private.caller_verified_email();
  _invite public.household_invites;
begin
  if (select auth.uid()) is null then
    raise exception 'You need to be signed in to decline an invitation.';
  end if;

  if _email is null then
    raise exception 'Confirm your email address before declining an invitation. Check your inbox for the confirmation link, then sign in again.';
  end if;

  select * into _invite
  from public.household_invites
  where id = p_invite_id;

  if not found then
    raise exception 'That invitation could not be found.';
  end if;

  if _invite.status <> 'pending' then
    raise exception 'That invitation has already been used.';
  end if;

  if _invite.email is null or lower(_invite.email) <> _email then
    raise exception 'That invitation was sent to a different email address.';
  end if;

  update public.household_invites
  set status = 'revoked'
  where id = _invite.id;
end;
$$;

create or replace function public.accept_household_invite_link(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  _user_id uuid := (select auth.uid());
  _invite public.household_invites;
  _already_member boolean;
begin
  if _user_id is null then
    raise exception 'You need to be signed in to join a household.';
  end if;

  if private.caller_verified_email() is null then
    raise exception 'Confirm your email address before joining a household. Check your inbox for the confirmation link, then sign in again.';
  end if;

  select * into _invite
  from public.household_invites
  where token = p_token
  for update;

  if not found then
    raise exception 'That invite link could not be found.';
  end if;

  if _invite.status = 'revoked' then
    raise exception 'That invite link has been revoked. Ask for a new one.';
  end if;

  if _invite.status = 'accepted' then
    raise exception 'That invite link has already been used. Ask for a new one.';
  end if;

  if _invite.expires_at is not null and _invite.expires_at <= now() then
    raise exception 'That invite link has expired. Ask for a new one.';
  end if;

  if _invite.status <> 'pending' then
    raise exception 'That invite link is no longer valid.';
  end if;

  select exists (
    select 1 from public.household_members m
    where m.household_id = _invite.household_id
      and m.user_id = _user_id
  ) into _already_member;

  if _already_member then
    return _invite.household_id;
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (_invite.household_id, _user_id, 'member');

  perform private.leave_empty_household_if_applicable(_user_id, _invite.household_id);

  update public.household_invites
  set status = 'accepted',
      accepted_by = _user_id,
      accepted_at = now()
  where id = _invite.id;

  return _invite.household_id;
end;
$$;