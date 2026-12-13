-- Muse NM4 — household-specific house_facts writes are adult-only; teens keep read access.

alter policy house_facts_insert on public.house_facts
  with check (
    household_id is not null
    and private.is_household_adult(household_id)
  );

alter policy house_facts_update on public.house_facts
  using (
    household_id is not null
    and private.is_household_adult(household_id)
  )
  with check (
    household_id is not null
    and private.is_household_adult(household_id)
  );

alter policy house_facts_delete on public.house_facts
  using (
    household_id is not null
    and private.is_household_adult(household_id)
  );