-- Muse H-1 / NH3 — household_people INSERT/UPDATE/DELETE are adult-only; teens keep SELECT.
-- One linked account per person row per household when user_id is set.

alter policy household_people_insert on public.household_people
  with check (private.is_household_adult(household_id));

alter policy household_people_update on public.household_people
  using (private.is_household_adult(household_id))
  with check (private.is_household_adult(household_id));

alter policy household_people_delete on public.household_people
  using (private.is_household_adult(household_id));

create unique index if not exists household_people_household_user_id_unique
  on public.household_people (household_id, user_id)
  where user_id is not null;