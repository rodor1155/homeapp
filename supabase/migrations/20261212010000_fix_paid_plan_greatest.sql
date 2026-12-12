-- Fix private.household_has_paid_plan(uuid) calling a non-existent function.
--
-- Production (12 Dec 2026): every call failed with SQLSTATE 42883:
--   function pg_catalog.greatest(timestamp with time zone, timestamp with time zone) does not exist
--   CONTEXT: PL/pgSQL function private.household_has_paid_plan(uuid) line 17 at IF
--
-- 20261028130000_paywall_gated_inserts.sql set search_path = '' and wrote
-- pg_catalog.greatest(a.expires_at, a.grace_period_expires_at). GREATEST and
-- LEAST are SQL parser builtins, not entries in pg_catalog, so qualifying them
-- with pg_catalog. makes the name unresolvable. Stripe-only households still
-- worked; the App Store branch never ran successfully, so invite and family-date
-- gated inserts failed for every household once that branch was evaluated.
--
-- Replace GREATEST with an expression that matches accessEndsAt() in
-- lib/appstore/entitlement.ts (the later of expires_at and grace_period_expires_at,
-- with NULL expires_at treated as "no expiry date — use grace only").

-- ---------------------------------------------------------------------------
-- The paid-plan check (same contract as 20261028130000; date logic only)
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
  ) then
    return true;
  end if;

  -- app_store_subscriptions arrives in 20261009100000; guard so this function
  -- still answers (Stripe only) on a database where that is not applied yet.
  -- PL/pgSQL plans the query below only when it runs, so a missing table is
  -- never touched.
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