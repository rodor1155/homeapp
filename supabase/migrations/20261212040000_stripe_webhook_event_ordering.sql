-- Stripe webhook ordering: remember the newest event we applied so a delayed
-- delivery cannot downgrade or resurrect entitlement. Mirrors last_event_at on
-- app_store_subscriptions (Muse H4).
--
-- Also teach household_has_paid_plan to honour current_period_end for Stripe,
-- matching isStripeRowEntitled() in lib/billing.ts at read time.

alter table public.subscriptions
  add column if not exists last_stripe_event_at timestamptz;

comment on column public.subscriptions.last_stripe_event_at is
  'Stripe Event.created for the last webhook that updated subscription fields; stale events are ignored.';

-- ---------------------------------------------------------------------------
-- Paid-plan check (Stripe branch: status + unexpired period)
-- ---------------------------------------------------------------------------

create or replace function private.household_has_paid_plan(p_household_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.subscriptions s
    where s.household_id = p_household_id
      and s.status in ('active', 'trialing')
      and (
        s.current_period_end is null
        or s.current_period_end > pg_catalog.now()
      )
  ) then
    return true;
  end if;

  if pg_catalog.to_regclass('public.app_store_subscriptions') is not null then
    if exists (
      select 1
      from public.app_store_subscriptions a
      where a.household_id = p_household_id
        and a.revoked_at is null
        and (
          case
            when a.expires_at is null then a.grace_period_expires_at
            when a.grace_period_expires_at > a.expires_at then a.grace_period_expires_at
            else a.expires_at
          end
        ) > pg_catalog.now()
    ) then
      return true;
    end if;
  end if;

  return false;
end;
$$;

revoke all on function private.household_has_paid_plan(uuid) from public, anon, authenticated;
grant execute on function private.household_has_paid_plan(uuid) to service_role;