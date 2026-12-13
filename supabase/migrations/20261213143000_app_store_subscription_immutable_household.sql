-- Muse H2: household_id on app_store_subscriptions is set at first claim and
-- must never move to another household (renewals and notifications only refresh
-- Apple-signed fields). The application already scopes updates by household_id;
-- this trigger blocks a mistaken or hostile service-role UPDATE.

create or replace function private.app_store_subscription_household_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.household_id is distinct from old.household_id then
    raise exception 'app_store_subscriptions.household_id is immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists app_store_subscriptions_household_immutable
  on public.app_store_subscriptions;

create trigger app_store_subscriptions_household_immutable
  before update on public.app_store_subscriptions
  for each row
  execute function private.app_store_subscription_household_immutable();