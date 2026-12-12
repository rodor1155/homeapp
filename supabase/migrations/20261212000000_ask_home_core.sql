-- Ask Home — household requests (teen asks an adult), a simple IOU ledger, and
-- house facts for "how does our house work?" answers.
--
-- Writes on house_requests and house_ledger_entries never go through the Data
-- API directly: `authenticated` gets SELECT only, same closed pattern as
-- household_invites / household_events after 20261028130000_paywall_gated_inserts.sql.
-- Rows are created or decided through SECURITY DEFINER RPCs that enforce
-- membership, role, and (for new requests) the paywall exception for teens
-- documented below.
--
-- house_facts is different: members can maintain their own household-specific
-- rows (INSERT/UPDATE/DELETE where household_id is not null). Rows with
-- household_id NULL are built-in British household defaults — readable by every
-- signed-in member, not editable through RLS.

-- ---------------------------------------------------------------------------
-- Teen role on household_members
-- ---------------------------------------------------------------------------
-- Until now `role` was free text defaulting to 'member'. Ask Home needs a
-- distinguishable teen membership for paywall and approval rules.

alter table public.household_members
  add constraint household_members_role_check
  check (role in ('owner', 'member', 'teen'));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function private.household_has_adult_role(p_household_id uuid)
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

revoke all on function private.household_has_adult_role(uuid) from public, anon, authenticated;
grant execute on function private.household_has_adult_role(uuid) to service_role;

-- No shared updated_at trigger existed in earlier migrations; keep it small
-- and private so PostgREST never exposes it.
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

revoke all on function private.touch_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- house_requests
-- ---------------------------------------------------------------------------

create table public.house_requests (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  person_id uuid not null references public.household_people(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('go_out', 'lift', 'money')),
  summary text not null,
  where_to text,
  starts_at timestamptz not null,
  back_by timestamptz,
  amount_pence integer check (
    amount_pence is null or (amount_pence > 0 and amount_pence <= 100000)
  ),
  note text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'declined', 'cancelled')),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  approved_back_by timestamptz,
  calendar_event_id uuid references public.household_events(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index house_requests_household_status_starts_idx
  on public.house_requests (household_id, status, starts_at desc);

comment on table public.house_requests is
  'Ask Home requests — a household person asks adults for permission (go out, lift, money). Decided through public.decide_house_request().';

alter table public.house_requests enable row level security;

create policy house_requests_select on public.house_requests
  for select to authenticated
  using (private.is_household_member(household_id));

drop trigger if exists house_requests_touch_updated_at on public.house_requests;
create trigger house_requests_touch_updated_at
  before update on public.house_requests
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- house_ledger_entries
-- ---------------------------------------------------------------------------

create table public.house_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  person_id uuid not null references public.household_people(id) on delete cascade,
  request_id uuid references public.house_requests(id) on delete set null,
  amount_pence integer not null check (amount_pence <> 0),
  note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index house_ledger_entries_household_person_created_idx
  on public.house_ledger_entries (household_id, person_id, created_at desc);

comment on table public.house_ledger_entries is
  'Simple household IOU ledger — positive amount_pence means the person owes the household. No payment rails; balance is summed in the app.';

alter table public.house_ledger_entries enable row level security;

create policy house_ledger_entries_select on public.house_ledger_entries
  for select to authenticated
  using (private.is_household_member(household_id));

-- ---------------------------------------------------------------------------
-- house_facts
-- ---------------------------------------------------------------------------

create table public.house_facts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid references public.households(id) on delete cascade,
  question text not null,
  answer text not null,
  keywords text[] not null default '{}',
  category text,
  created_at timestamptz not null default now()
);

create index house_facts_household_idx
  on public.house_facts (household_id);

comment on table public.house_facts is
  'Short answers for Ask Home / household help. household_id NULL = global default readable by all members; non-null rows are owned by that household.';

alter table public.house_facts enable row level security;

create policy house_facts_select on public.house_facts
  for select to authenticated
  using (
    household_id is null
    or private.is_household_member(household_id)
  );

create policy house_facts_insert on public.house_facts
  for insert to authenticated
  with check (
    household_id is not null
    and private.is_household_member(household_id)
  );

create policy house_facts_update on public.house_facts
  for update to authenticated
  using (
    household_id is not null
    and private.is_household_member(household_id)
  )
  with check (
    household_id is not null
    and private.is_household_member(household_id)
  );

create policy house_facts_delete on public.house_facts
  for delete to authenticated
  using (
    household_id is not null
    and private.is_household_member(household_id)
  );

-- ---------------------------------------------------------------------------
-- Explicit Data API grants (20261020120000 pattern)
-- ---------------------------------------------------------------------------

revoke all on public.house_requests from anon, authenticated;
grant select on public.house_requests to authenticated;
grant all on public.house_requests to service_role;

revoke all on public.house_ledger_entries from anon, authenticated;
grant select on public.house_ledger_entries to authenticated;
grant all on public.house_ledger_entries to service_role;

revoke all on public.house_facts from anon, authenticated;
grant select, insert, update, delete on public.house_facts to authenticated;
grant all on public.house_facts to service_role;

-- ---------------------------------------------------------------------------
-- public.create_house_request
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

revoke all on function public.create_house_request(
  uuid, uuid, text, text, timestamptz, timestamptz, text, integer, text
) from public, anon;
grant execute on function public.create_house_request(
  uuid, uuid, text, text, timestamptz, timestamptz, text, integer, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- public.decide_house_request
-- ---------------------------------------------------------------------------

create or replace function public.decide_house_request(
  p_request_id uuid,
  p_status text,
  p_note text default null,
  p_approved_back_by timestamptz default null
)
returns public.house_requests
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _req public.house_requests;
  _effective_back timestamptz;
  _status_date date;
  _status_text text;
  _event_title text;
  _event_notes text;
  _event_id uuid;
  _ledger_note text;
begin
  if _uid is null then
    raise exception 'You are not signed in.' using errcode = '42501';
  end if;

  if p_status not in ('approved', 'declined') then
    raise exception 'Status must be approved or declined.' using errcode = '22023';
  end if;

  select * into _req
  from public.house_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception 'Request not found.' using errcode = 'P0002';
  end if;

  if _req.status <> 'pending' then
    raise exception 'That request has already been decided.' using errcode = '22023';
  end if;

  if not private.household_has_adult_role(_req.household_id) then
    raise exception 'Only an adult in the household can decide requests.'
      using errcode = '42501';
  end if;

  update public.house_requests
  set
    status = p_status,
    decided_by = _uid,
    decided_at = pg_catalog.now(),
    decision_note = nullif(trim(p_note), ''),
    approved_back_by = case when p_status = 'approved' then p_approved_back_by else null end
  where id = p_request_id
  returning * into _req;

  if p_status = 'declined' then
    return _req;
  end if;

  -- Approved path -----------------------------------------------------------
  _effective_back := coalesce(p_approved_back_by, _req.back_by);

  if _req.kind = 'go_out' then
    _status_date := (_req.starts_at at time zone 'Europe/London')::date;
    _status_text := 'Out - back by '
      || to_char(_effective_back at time zone 'Europe/London', 'HH24:MI');

    insert into public.person_day_status (
      household_id,
      person_id,
      status_date,
      status_text,
      updated_at
    )
    values (
      _req.household_id,
      _req.person_id,
      _status_date,
      _status_text,
      pg_catalog.now()
    )
    on conflict (person_id, status_date) do update
      set status_text = excluded.status_text,
          updated_at = pg_catalog.now();
  end if;

  if _req.kind in ('go_out', 'lift') then
    _event_title := case _req.kind
      when 'go_out' then 'Out: ' || _req.summary
      when 'lift' then 'Lift: ' || _req.summary
    end;

    _event_notes := trim(both E'\n' from concat_ws(
      E'\n',
      case when _req.where_to is not null then 'Where: ' || _req.where_to else null end,
      'From: '
        || to_char(_req.starts_at at time zone 'Europe/London', 'HH24:MI')
        || case
             when _effective_back is not null then
               ' · Back by '
                 || to_char(_effective_back at time zone 'Europe/London', 'HH24:MI')
             else ''
           end,
      nullif(trim(_req.note), ''),
      case
        when nullif(trim(p_note), '') is not null then 'Adult note: ' || trim(p_note)
        else null
      end
    ));

    -- public.create_household_event() only accepts a calendar date (no times)
    -- and enforces the family-dates paywall. Approved Ask Home outings are
    -- system side-effects of an adult decision, so we insert inline with the
    -- same household/person checks but no plan gate.
    if not exists (
      select 1 from public.household_people p
      where p.id = _req.person_id and p.household_id = _req.household_id
    ) then
      raise exception 'That person isn''t in your household.'
        using errcode = '42501';
    end if;

    insert into public.household_events (
      household_id,
      title,
      event_date,
      event_type,
      person_id,
      notes
    )
    values (
      _req.household_id,
      _event_title,
      (_req.starts_at at time zone 'Europe/London')::date,
      'home',
      _req.person_id,
      nullif(_event_notes, '')
    )
    returning id into _event_id;

    update public.house_requests
    set calendar_event_id = _event_id
    where id = p_request_id
    returning * into _req;
  end if;

  if _req.kind = 'money' then
    _ledger_note := coalesce(
      nullif(trim(_req.summary), ''),
      'Money request'
    );

    insert into public.house_ledger_entries (
      household_id,
      person_id,
      request_id,
      amount_pence,
      note,
      created_by
    )
    values (
      _req.household_id,
      _req.person_id,
      _req.id,
      _req.amount_pence,
      _ledger_note,
      _uid
    );
  end if;

  return _req;
end;
$$;

revoke all on function public.decide_house_request(
  uuid, text, text, timestamptz
) from public, anon;
grant execute on function public.decide_house_request(
  uuid, text, text, timestamptz
) to authenticated;

-- ---------------------------------------------------------------------------
-- public.cancel_house_request
-- ---------------------------------------------------------------------------

create or replace function public.cancel_house_request(p_request_id uuid)
returns public.house_requests
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _req public.house_requests;
begin
  if _uid is null then
    raise exception 'You are not signed in.' using errcode = '42501';
  end if;

  select * into _req
  from public.house_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception 'Request not found.' using errcode = 'P0002';
  end if;

  if _req.status <> 'pending' then
    raise exception 'Only a pending request can be cancelled.' using errcode = '22023';
  end if;

  if not (
    _req.created_by = _uid
    or exists (
      select 1
      from public.household_people p
      where p.id = _req.person_id
        and p.household_id = _req.household_id
        and p.user_id = _uid
    )
  ) then
    raise exception 'You can only cancel your own request.'
      using errcode = '42501';
  end if;

  update public.house_requests
  set status = 'cancelled'
  where id = p_request_id
  returning * into _req;

  return _req;
end;
$$;

revoke all on function public.cancel_house_request(uuid) from public, anon;
grant execute on function public.cancel_house_request(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- public.person_ledger_balance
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
begin
  if auth.uid() is null then
    raise exception 'You are not signed in.' using errcode = '42501';
  end if;

  if not private.is_household_member(p_household_id) then
    raise exception 'You are not a member of that household.'
      using errcode = '42501';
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

  select coalesce(sum(l.amount_pence), 0)::integer
  into _total
  from public.house_ledger_entries l
  where l.household_id = p_household_id
    and l.person_id = p_person_id;

  return _total;
end;
$$;

revoke all on function public.person_ledger_balance(uuid, uuid) from public, anon;
grant execute on function public.person_ledger_balance(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Built-in house facts (household_id NULL)
-- ---------------------------------------------------------------------------

insert into public.house_facts (household_id, question, answer, keywords, category) values
(
  null,
  'When is bin day?',
  'Check the council calendar or the note on the bin cupboard. Add your usual collection day in Settings → Guest pack so everyone sees the same answer.',
  array['bins', 'rubbish', 'recycling', 'collection', 'wheelie'],
  'bins'
),
(
  null,
  'The wifi is slow or not working — what should I try?',
  'Turn the router off at the wall, wait thirty seconds, turn it back on, and give it two minutes. Check the wifi name and password in Settings → Guest pack. If it still fails, note whether the lights are red and tell an adult.',
  array['wifi', 'internet', 'router', 'broadband', 'offline'],
  'wifi'
),
(
  null,
  'Where is the router and does it matter?',
  'The router lives where an adult set it up — often the hall cupboard or under the stairs. It works best in the open, off the floor, away from thick walls and microwaves. Add your exact spot in Settings if others keep asking.',
  array['router', 'wifi', 'broadband', 'signal'],
  'wifi'
),
(
  null,
  'How do I reboot the router safely?',
  'Use the power switch on the router or pull the plug at the wall — not the fiddly backup battery if it has one. Wait thirty seconds, power on, and leave it alone while the lights settle. Do not press reset unless an adult asks you to.',
  array['router', 'reboot', 'restart', 'wifi'],
  'wifi'
),
(
  null,
  'The boiler shows low pressure — what do I do?',
  'With an adult present: check the pressure gauge on the boiler — many UK systems sit around 1 to 1.5 bar when cold. If it is low, follow the boiler manual for topping up via the filling loop. Add your usual reading and instructions in Settings.',
  array['boiler', 'pressure', 'heating', 'radiators'],
  'boiler'
),
(
  null,
  'Is the boiler still under warranty?',
  'Warranty details are in the paperwork folder or the installer''s email — add the expiry date and provider in Settings so nobody has to hunt. If you smell gas, open windows, leave the house, and call the emergency gas number — do not search for paperwork first.',
  array['boiler', 'warranty', 'service', 'gas'],
  'boiler'
),
(
  null,
  'How do I turn the water off?',
  'The stopcock is usually under the kitchen sink, in the airing cupboard, or by the front door. Turn it clockwise to shut off the mains. Add where yours is in Settings — in a leak, shut the stopcock first, then tell an adult.',
  array['stopcock', 'water', 'leak', 'mains', 'tap'],
  'other'
),
(
  null,
  'There is a water leak — what do I do first?',
  'Tell an adult straight away. Turn off the stopcock if you can reach it safely, move valuables off the floor, and catch drips with towels. Do not touch electrics near water. Add your stopcock location in Settings.',
  array['leak', 'water', 'flood', 'stopcock', 'emergency'],
  'other'
),
(
  null,
  'Where is the fuse box and what do I do if the power trips?',
  'The consumer unit is often under the stairs, in the garage, or in a utility cupboard. Flip the tripped switch fully off, then on. If it trips again, stop and get an adult — do not keep resetting. Add a note in Settings if yours is hard to find.',
  array['fuse', 'electric', 'trip', 'consumer unit', 'power cut'],
  'other'
),
(
  null,
  'What is our home insurance excess?',
  'The excess is in the policy documents or renewal email — add the amount and insurer in Settings. For a burglary or serious damage, call an adult first; they will use the policy number on the documents.',
  array['insurance', 'excess', 'policy', 'claim'],
  'insurance'
),
(
  null,
  'The washing machine will not drain — anything simple to try?',
  'Turn it off at the wall. Check the filter behind the small panel at the bottom front — have a towel ready. Clear coins or fluff. If water is still stuck or it hums without draining, leave it off and tell an adult.',
  array['washing machine', 'drain', 'filter', 'laundry'],
  'other'
),
(
  null,
  'The smoke alarm is beeping — what does that mean?',
  'A single beep every minute or so often means a low battery — tell an adult to replace it. Continuous loud alarm means smoke or fumes: leave the house and call 999. Add where spare batteries are kept in Settings.',
  array['smoke alarm', 'beep', 'fire', 'co'],
  'other'
),
(
  null,
  'A radiator is cold at the top — can I bleed it?',
  'Only with an adult. They will use a radiator key, hold a cloth under the valve, and open it until water runs steadily. Add which radiators are tricky in Settings. If the boiler pressure drops afterwards, an adult may need to top it up.',
  array['radiator', 'bleed', 'heating', 'cold'],
  'boiler'
),
(
  null,
  'How do I switch the TV or console to the right input?',
  'Use the TV remote''s Source or Input button and pick HDMI — consoles are often HDMI 1 or 2. Add which port is which in Settings so nobody cycles through every input at volume full.',
  array['tv', 'hdmi', 'console', 'xbox', 'playstation', 'switch'],
  'other'
),
(
  null,
  'The doorbell is not working — what should I check?',
  'Check whether it is battery or wired. For battery models, replace the doorbell battery; for the chime unit too if yours is wireless. If it still fails, tell an adult — add the model and battery type in Settings.',
  array['doorbell', 'ring', 'battery', 'chime'],
  'other'
),
(
  null,
  'Where do we read the gas or electricity meter?',
  'Meters are often under the stairs, in a ground-floor cupboard, or in an outside box. Note the reading and the date — add meter locations and how to send readings to your supplier in Settings.',
  array['meter', 'gas', 'electric', 'reading', 'energy'],
  'other'
),
(
  null,
  'Who does the school run and when?',
  'Check this week''s rota on the calendar or Family tab. Add who usually does morning and afternoon runs in Settings or a shared note so plans don''t rely on one person''s memory.',
  array['school run', 'pick up', 'drop off', 'school'],
  'other'
),
(
  null,
  'Where is the spare key kept?',
  'Spare keys should only be shared with trusted neighbours or family — add where yours lives (lockbox, neighbour, relative) in Settings. If you are locked out, call an adult before trying to climb in.',
  array['spare key', 'lockout', 'keys'],
  'other'
),
(
  null,
  'Where should parcels go when we are out?',
  'Add your safe place — porch box, neighbour, reception — in Settings. Never put the door code in a note here; tell deliverers the safe spot or reschedule. If a valuable parcel is missing, tell an adult promptly.',
  array['parcels', 'delivery', 'amazon', 'safe place'],
  'other'
),
(
  null,
  'What emergency numbers should I know?',
  '999 for police, fire, or ambulance when someone is in danger. 111 for urgent medical advice in the UK. 105 for power cuts. Add your GP, dentist, and neighbours'' numbers in Settings — never put personal numbers in shared defaults.',
  array['emergency', '999', '111', 'phone', 'help'],
  'other'
);