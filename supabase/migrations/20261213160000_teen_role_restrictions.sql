-- Muse H13 — teens are household members for day-to-day data, not for admin
-- surfaces (invites, secret tokens, household settings, billing-adjacent RPCs).

-- ---------------------------------------------------------------------------
-- household_invites (email + link invites)
-- ---------------------------------------------------------------------------
-- INSERT has no RLS policy on production (20261028130000 paywall_gated_inserts:
-- revoked INSERT + dropped household_invites_insert). Invites go through
-- public.create_household_invite() below.

alter policy household_invites_select on public.household_invites
  using (private.is_household_adult(household_id));

alter policy household_invites_update on public.household_invites
  using (private.is_household_adult(household_id))
  with check (private.is_household_adult(household_id));

alter policy household_invites_delete on public.household_invites
  using (private.is_household_adult(household_id));

-- ---------------------------------------------------------------------------
-- person_kid_links (kid-view secret URLs)
-- ---------------------------------------------------------------------------

alter policy person_kid_links_select on public.person_kid_links
  using (private.is_household_adult(household_id));

alter policy person_kid_links_insert on public.person_kid_links
  with check (
    private.is_household_adult(household_id)
    and exists (
      select 1
      from public.household_people p
      where p.id = person_id
        and p.household_id = person_kid_links.household_id
        and p.kind = 'child'
    )
  );

alter policy person_kid_links_update on public.person_kid_links
  using (private.is_household_adult(household_id))
  with check (
    private.is_household_adult(household_id)
    and exists (
      select 1
      from public.household_people p
      where p.id = person_id
        and p.household_id = person_kid_links.household_id
        and p.kind = 'child'
    )
  );

alter policy person_kid_links_delete on public.person_kid_links
  using (private.is_household_adult(household_id));

-- ---------------------------------------------------------------------------
-- household_calendar_feeds (outbound ICS subscribe token)
-- ---------------------------------------------------------------------------

alter policy household_calendar_feeds_select on public.household_calendar_feeds
  using (private.is_household_adult(household_id));

alter policy household_calendar_feeds_insert on public.household_calendar_feeds
  with check (private.is_household_adult(household_id));

alter policy household_calendar_feeds_update on public.household_calendar_feeds
  using (private.is_household_adult(household_id))
  with check (private.is_household_adult(household_id));

alter policy household_calendar_feeds_delete on public.household_calendar_feeds
  using (private.is_household_adult(household_id));

-- ---------------------------------------------------------------------------
-- households (guest pack, locale, name — settings surface)
-- ---------------------------------------------------------------------------

alter policy households_update on public.households
  using (private.is_household_adult(id))
  with check (private.is_household_adult(id));

-- ---------------------------------------------------------------------------
-- household_events — adults may delete key dates; teens may not
-- ---------------------------------------------------------------------------

alter policy household_events_delete on public.household_events
  using (private.is_household_adult(household_id));

-- ---------------------------------------------------------------------------
-- public.create_household_invite — RPC bypassed revoked INSERT grant
-- ---------------------------------------------------------------------------

create or replace function public.create_household_invite(
  p_household_id uuid,
  p_email text default null,
  p_token text default null,
  p_expires_at timestamptz default null
)
returns public.household_invites
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _row public.household_invites;
begin
  if _uid is null then
    raise exception 'You are not signed in.' using errcode = '42501';
  end if;

  if not private.is_household_adult(p_household_id) then
    raise exception 'You are not a member of that household.'
      using errcode = '42501';
  end if;

  if not private.household_has_paid_plan(p_household_id) then
    raise exception 'plan_required' using errcode = '42501';
  end if;

  if p_email is null and p_token is null then
    raise exception 'An invitation needs an email address or a link.'
      using errcode = '22023';
  end if;

  insert into public.household_invites
    (household_id, email, token, expires_at, invited_by, status)
  values
    (p_household_id, p_email, p_token, p_expires_at, _uid, 'pending')
  returning * into _row;

  return _row;
end;
$$;