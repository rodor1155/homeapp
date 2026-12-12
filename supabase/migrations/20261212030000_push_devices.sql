-- APNs device tokens for signed-in users (Ask Home push groundwork).
-- Household id is optional metadata; tokens are never shared across members.

create table if not exists public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  household_id uuid references public.households(id) on delete set null,
  platform text not null default 'ios' check (platform = 'ios'),
  token text not null unique,
  environment text not null check (environment in ('sandbox', 'production')),
  app_version text,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists push_devices_user_id_idx on public.push_devices(user_id);
create index if not exists push_devices_user_active_idx
  on public.push_devices(user_id)
  where revoked_at is null;

alter table public.push_devices enable row level security;

revoke all on public.push_devices from anon, authenticated;
grant select, insert, update, delete on public.push_devices to authenticated;
grant all on public.push_devices to service_role;

-- Callers may touch only their own rows; no cross-member token reads.
create policy push_devices_select on public.push_devices
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy push_devices_insert on public.push_devices
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy push_devices_update on public.push_devices
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy push_devices_delete on public.push_devices
  for delete to authenticated
  using (user_id = (select auth.uid()));