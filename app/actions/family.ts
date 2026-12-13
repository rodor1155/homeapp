"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalisePostcode } from "@/lib/address-lookup";
import {
  asEventType,
  asPersonKind,
  asPersonRelation,
  parseDateParts,
  type HouseholdPerson,
} from "@/lib/family";
import { asMemberColour, nextFreeColour } from "@/lib/member-colours";
import { assertInboundFeedCapacity } from "@/lib/calendar-inbound-feeds";
import { syncHouseholdCalendar } from "@/lib/household-calendar";
import { normaliseCalendarUrl } from "@/lib/ics";
import { syncSchoolCalendar } from "@/lib/school-calendar";
import { getEntitlements, UPGRADE_MESSAGE } from "@/lib/billing";
import { insertHouseholdEvent } from "@/lib/gated-inserts";
import { queryActiveMembership } from "@/lib/household";
import { createClient } from "@/lib/supabase-server";

/* People, schools, key dates and the household's own linked calendars.
   Everything here runs on the cookie client, so RLS decides what the caller
   can touch; the household is resolved the same way the rest of the app
   resolves it — the most recently joined membership. */

export type FamilyState =
  | {
      error?: string;
      ok?: boolean;
      /** The household needs the paid plan for this; show the paywall. */
      upgrade?: boolean;
    }
  | undefined;

type Caller =
  | { ok: false; error: string }
  | { ok: true; householdId: string; userEmail: string | null; role: string };

const ADULT_ONLY_PEOPLE_MESSAGE =
  "Only adults can add or change people in this household.";

function adultPeopleGuard(role: string): FamilyState | null {
  if (role === "owner" || role === "member") return null;
  return { error: ADULT_ONLY_PEOPLE_MESSAGE };
}

async function resolveCaller(supabase: SupabaseClient): Promise<Caller> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/sign-in");

  const { data: membership } = await queryActiveMembership(
    supabase,
    user.id
  );
  if (!membership) {
    return { ok: false, error: "No household found for your account." };
  }

  return {
    ok: true,
    householdId: membership.household_id as string,
    userEmail: user.email ?? null,
    role: membership.role as string,
  };
}

function text(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

/** A trimmed value, or null for the empty string — how every optional column is written. */
function optional(formData: FormData, key: string): string | null {
  const value = text(formData, key);
  return value ? value : null;
}


/** Normalise a school name for select-or-insert: trim + casefold. */
function normaliseSchoolName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-GB");
}

/**
 * Ensure a referenced school belongs to this household. Rejects cross-household
 * ids that RLS alone would not catch on insert of a person/event row.
 */
async function assertSchoolInHousehold(
  supabase: SupabaseClient,
  householdId: string,
  schoolId: string
): Promise<string | null> {
  const { data } = await supabase
    .from("schools")
    .select("id")
    .eq("id", schoolId)
    .eq("household_id", householdId)
    .maybeSingle();
  return data ? null : "That school isn’t in your household.";
}

async function assertPersonInHousehold(
  supabase: SupabaseClient,
  householdId: string,
  personId: string
): Promise<string | null> {
  const { data } = await supabase
    .from("household_people")
    .select("id")
    .eq("id", personId)
    .eq("household_id", householdId)
    .maybeSingle();
  return data ? null : "That person isn’t in your household.";
}

/**
 * Find a school by normalised name in the household, or insert one. Surfaces
 * create errors so the child form can show them.
 */
async function findOrCreateSchool(
  supabase: SupabaseClient,
  householdId: string,
  name: string
): Promise<{ id: string } | { error: string }> {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed) return { error: "Give the school a name." };
  const needle = normaliseSchoolName(trimmed);

  const { data: existing, error: listErr } = await supabase
    .from("schools")
    .select("id, name")
    .eq("household_id", householdId);
  if (listErr) return { error: listErr.message };

  const hit = (existing ?? []).find(
    (row) => normaliseSchoolName(String(row.name ?? "")) === needle
  );
  if (hit) return { id: hit.id as string };

  const { data: created, error: schoolError } = await supabase
    .from("schools")
    .insert({ household_id: householdId, name: trimmed })
    .select("id")
    .single();
  if (schoolError) {
    // Unique race: someone else minted the same name — re-select.
    const { data: again } = await supabase
      .from("schools")
      .select("id, name")
      .eq("household_id", householdId);
    const raced = (again ?? []).find(
      (row) => normaliseSchoolName(String(row.name ?? "")) === needle
    );
    if (raced) return { id: raced.id as string };
    return { error: schoolError.message };
  }
  return { id: created.id as string };
}


/** A real calendar date, so 2026-02-31 can't be stored. */
function isRealDate(value: string): boolean {
  const parts = parseDateParts(value);
  if (!parts) return false;
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  return (
    date.getUTCFullYear() === parts.year &&
    date.getUTCMonth() === parts.month - 1 &&
    date.getUTCDate() === parts.day
  );
}

/**
 * The three screens any of this shows up on. /calendar is in here because a
 * date can now be added from it as well as from /family, and a month that
 * still showed the old list would be the one thing you'd notice.
 */
function refresh() {
  revalidatePath("/family");
  revalidatePath("/calendar");
  revalidatePath("/dashboard");
}

// --- people --------------------------------------------------------------

/** Add someone, or save the edits to someone already here. */
export async function savePerson(
  _prev: FamilyState,
  formData: FormData
): Promise<FamilyState> {
  const personId = text(formData, "person_id");
  const name = text(formData, "name");
  const kind = asPersonKind(text(formData, "kind") || "adult");
  // Off-list or blank is stored as null: the relation is a nicety, and
  // refusing the save over one would be out of proportion.
  const relation = asPersonRelation(text(formData, "relation"));
  const birthday = optional(formData, "birthday");
  let schoolId = optional(formData, "school_id");
  const newSchoolName = optional(formData, "new_school_name");
  const yearGroup = optional(formData, "year_group");
  const notes = optional(formData, "notes");
  const colourRaw = optional(formData, "colour");
  const colour = colourRaw ? asMemberColour(colourRaw) : null;

  if (!name) return { error: "Give this person a name." };
  if (colourRaw && !colour) {
    return { error: "Pick a colour from the list." };
  }
  if (!kind) return { error: "Choose whether this is a grown-up or a child." };

  if (birthday) {
    if (!isRealDate(birthday)) {
      return { error: "That birthday isn’t a real date." };
    }
    if ((parseDateParts(birthday)?.year ?? 0) < 1900) {
      return { error: "Check the year on that birthday." };
    }
    if (new Date(`${birthday}T00:00:00Z`).getTime() > Date.now()) {
      return { error: "That birthday is in the future." };
    }
  }

  const supabase = await createClient();
  const caller = await resolveCaller(supabase);
  if (!caller.ok) return { error: caller.error };
  const blocked = adultPeopleGuard(caller.role);
  if (blocked) return blocked;

  // Child form can mint a school in the same save when the list is empty (or
  // when the household types a new name instead of picking). Adults ignore it.
  // Select-or-insert by normalised name so a double submit doesn't mint twice.
  if (kind === "child" && newSchoolName && !schoolId) {
    const minted = await findOrCreateSchool(
      supabase,
      caller.householdId,
      newSchoolName
    );
    if ("error" in minted) return { error: minted.error };
    schoolId = minted.id;
  }

  if (kind === "child" && schoolId) {
    const schoolErr = await assertSchoolInHousehold(
      supabase,
      caller.householdId,
      schoolId
    );
    if (schoolErr) return { error: schoolErr };
  }

  const values = {
    name,
    kind,
    relation,
    birthday,
    school_id: kind === "child" ? schoolId : null,
    year_group: kind === "child" ? yearGroup : null,
    notes,
  };

  if (personId) {
    const { error } = await supabase
      .from("household_people")
      .update({ ...values, ...(colour ? { colour } : {}) })
      .eq("id", personId)
      .eq("household_id", caller.householdId);
    if (error) return { error: error.message };
  } else {
    let assignColour = colour;
    if (!assignColour) {
      const { data: existing } = await supabase
        .from("household_people")
        .select("id, sort_order, colour")
        .eq("household_id", caller.householdId);
      assignColour = nextFreeColour(
        (existing as Pick<HouseholdPerson, "id" | "sort_order" | "colour">[]) ??
          []
      );
    }
    const { error } = await supabase.from("household_people").insert({
      household_id: caller.householdId,
      ...values,
      colour: assignColour,
    });
    if (error) return { error: error.message };
  }

  refresh();
  return { ok: true };
}

export async function deletePerson(
  _prev: FamilyState,
  formData: FormData
): Promise<FamilyState> {
  const personId = text(formData, "person_id");
  if (!personId) return { error: "Missing person." };

  const supabase = await createClient();
  const caller = await resolveCaller(supabase);
  if (!caller.ok) return { error: caller.error };
  const blocked = adultPeopleGuard(caller.role);
  if (blocked) return blocked;

  const { error } = await supabase
    .from("household_people")
    .delete()
    .eq("id", personId)
    .eq("household_id", caller.householdId);
  if (error) return { error: error.message };

  refresh();
  return { ok: true };
}

// --- schools -------------------------------------------------------------

export async function saveSchool(
  _prev: FamilyState,
  formData: FormData
): Promise<FamilyState> {
  const schoolId = text(formData, "school_id");
  const name = text(formData, "name");
  const address = optional(formData, "address");
  const postcodeRaw = optional(formData, "postcode");
  const notes = optional(formData, "notes");
  const calendarTitle = optional(formData, "calendar_title");
  const calendarRaw = text(formData, "calendar_url");

  if (!name) return { error: "Give the school a name." };

  // Tidied to "SW1A 1AA" when it is one, kept as typed when it isn't — a
  // school outside the UK still has something worth writing in the box.
  const postcode = postcodeRaw
    ? normalisePostcode(postcodeRaw) ?? postcodeRaw
    : null;

  let calendarUrl: string | null = null;
  if (calendarRaw) {
    const normalised = normaliseCalendarUrl(calendarRaw);
    if ("error" in normalised) return { error: normalised.error };
    calendarUrl = normalised.url;
  }

  const supabase = await createClient();
  const caller = await resolveCaller(supabase);
  if (!caller.ok) return { error: caller.error };

  let savedId = schoolId;
  let previousUrl: string | null = null;

  if (schoolId) {
    const { data: existing } = await supabase
      .from("schools")
      .select("calendar_url")
      .eq("id", schoolId)
      .eq("household_id", caller.householdId)
      .maybeSingle();
    previousUrl = (existing?.calendar_url as string | null) ?? null;
  }

  try {
    const feedCap = await assertInboundFeedCapacity(
      supabase,
      caller.householdId,
      previousUrl,
      calendarUrl
    );
    if (feedCap) return { error: feedCap };
  } catch (error) {
    console.error("[family] calendar feed cap check failed", error);
    return { error: "We couldn’t save that calendar just now." };
  }

  const values = {
    name,
    address,
    postcode,
    notes,
    calendar_url: calendarUrl,
    calendar_title: calendarTitle,
  };

  if (schoolId) {
    const { error } = await supabase
      .from("schools")
      .update(values)
      .eq("id", schoolId)
      .eq("household_id", caller.householdId);
    if (error) return { error: error.message };
  } else {
    // Add path: never silently overwrite an existing school that matches by
    // normalised name — mint-from-child reuses via findOrCreateSchool; the
    // Schools form should open the row to edit instead.
    const needle = normaliseSchoolName(name);
    const { data: listed, error: listErr } = await supabase
      .from("schools")
      .select("id, name")
      .eq("household_id", caller.householdId);
    if (listErr) return { error: listErr.message };
    const clash = (listed ?? []).find(
      (row) => normaliseSchoolName(String(row.name ?? "")) === needle
    );
    if (clash) {
      return {
        error: "That school is already on the list — open it to edit.",
      };
    }

    const { data, error } = await supabase
      .from("schools")
      .insert({ household_id: caller.householdId, ...values })
      .select("id")
      .single();
    if (error) {
      // Unique race: another save minted the same name first.
      if (error.code === "23505") {
        return {
          error: "That school is already on the list — open it to edit.",
        };
      }
      return { error: error.message };
    }
    savedId = data.id as string;
  }

  // A changed link is fetched straight away so the household sees dates (or
  // the reason there are none) without pressing Refresh. Clearing it runs too:
  // that is what drops the cached rows. Never allowed to fail the save.
  if (savedId && calendarUrl !== previousUrl) {
    try {
      await syncSchoolCalendar(savedId);
    } catch (error) {
      console.error("[family] calendar sync failed", savedId, error);
    }
  }

  refresh();
  return { ok: true };
}

/**
 * Re-read a school's feed now. The school is looked up on the cookie client
 * first, so RLS is what decides whether this household may sync it — the sync
 * itself runs on the service role.
 */
export async function refreshSchoolCalendar(
  _prev: FamilyState,
  formData: FormData
): Promise<FamilyState> {
  const schoolId = text(formData, "school_id");
  if (!schoolId) return { error: "Missing school." };

  const supabase = await createClient();
  const caller = await resolveCaller(supabase);
  if (!caller.ok) return { error: caller.error };

  const { data: school } = await supabase
    .from("schools")
    .select("id, calendar_url")
    .eq("id", schoolId)
    .eq("household_id", caller.householdId)
    .maybeSingle();
  if (!school) return { error: "We couldn’t find that school." };
  if (!(school.calendar_url as string | null)?.trim()) {
    return { error: "Add a calendar link first." };
  }

  let result;
  try {
    result = await syncSchoolCalendar(schoolId);
  } catch (error) {
    console.error("[family] calendar refresh failed", schoolId, error);
    return { error: "We couldn’t read that calendar just now." };
  }

  refresh();
  return result.error ? { error: result.error } : { ok: true };
}

/**
 * Remove a school. Anyone who was at it keeps their row — the foreign key
 * sets their `school_id` back to null.
 */
export async function deleteSchool(
  _prev: FamilyState,
  formData: FormData
): Promise<FamilyState> {
  const schoolId = text(formData, "school_id");
  if (!schoolId) return { error: "Missing school." };

  const supabase = await createClient();
  const caller = await resolveCaller(supabase);
  if (!caller.ok) return { error: caller.error };

  const { error } = await supabase
    .from("schools")
    .delete()
    .eq("id", schoolId)
    .eq("household_id", caller.householdId);
  if (error) return { error: error.message };

  refresh();
  return { ok: true };
}

// --- the household's own shared calendars --------------------------------

/**
 * Link a calendar the household shares, or save the edits to one. The same
 * rules a school's feed gets: the link is validated before it is stored, and
 * a changed one is read straight away so the page can show dates (or say why
 * there are none) without anybody pressing Refresh.
 */
export async function saveHouseholdCalendar(
  _prev: FamilyState,
  formData: FormData
): Promise<FamilyState> {
  const calendarId = text(formData, "calendar_id");
  const name = text(formData, "name");
  const calendarTitle = optional(formData, "calendar_title");
  const calendarRaw = text(formData, "calendar_url");

  if (!name) return { error: "Give the calendar a name." };

  let calendarUrl: string | null = null;
  if (calendarRaw) {
    const normalised = normaliseCalendarUrl(calendarRaw);
    if ("error" in normalised) return { error: normalised.error };
    calendarUrl = normalised.url;
  }

  const supabase = await createClient();
  const caller = await resolveCaller(supabase);
  if (!caller.ok) return { error: caller.error };

  let savedId = calendarId;
  let previousUrl: string | null = null;

  if (calendarId) {
    const { data: existing } = await supabase
      .from("household_calendars")
      .select("calendar_url")
      .eq("id", calendarId)
      .eq("household_id", caller.householdId)
      .maybeSingle();
    previousUrl = (existing?.calendar_url as string | null) ?? null;
  }

  try {
    const feedCap = await assertInboundFeedCapacity(
      supabase,
      caller.householdId,
      previousUrl,
      calendarUrl
    );
    if (feedCap) return { error: feedCap };
  } catch (error) {
    console.error("[family] household calendar feed cap check failed", error);
    return { error: "We couldn’t save that calendar just now." };
  }

  const values = {
    name,
    calendar_url: calendarUrl,
    calendar_title: calendarTitle,
  };

  if (calendarId) {
    const { error } = await supabase
      .from("household_calendars")
      .update(values)
      .eq("id", calendarId)
      .eq("household_id", caller.householdId);
    if (error) return { error: error.message };
  } else {
    const { data, error } = await supabase
      .from("household_calendars")
      .insert({ household_id: caller.householdId, ...values })
      .select("id")
      .single();
    if (error) return { error: error.message };
    savedId = data.id as string;
  }

  // Clearing the link runs the sync too — that is what drops the cached
  // occurrences. Never allowed to fail the save.
  if (savedId && calendarUrl !== previousUrl) {
    try {
      await syncHouseholdCalendar(savedId);
    } catch (error) {
      console.error("[family] household calendar sync failed", savedId, error);
    }
  }

  refresh();
  return { ok: true };
}

/**
 * Re-read one of the household's feeds now. Looked up on the cookie client
 * first, so RLS decides whether this household may sync it — the sync itself
 * runs on the service role.
 */
export async function refreshHouseholdCalendar(
  _prev: FamilyState,
  formData: FormData
): Promise<FamilyState> {
  const calendarId = text(formData, "calendar_id");
  if (!calendarId) return { error: "Missing calendar." };

  const supabase = await createClient();
  const caller = await resolveCaller(supabase);
  if (!caller.ok) return { error: caller.error };

  const { data: calendar } = await supabase
    .from("household_calendars")
    .select("id, calendar_url")
    .eq("id", calendarId)
    .eq("household_id", caller.householdId)
    .maybeSingle();
  if (!calendar) return { error: "We couldn’t find that calendar." };
  if (!(calendar.calendar_url as string | null)?.trim()) {
    return { error: "Add a calendar link first." };
  }

  let result;
  try {
    result = await syncHouseholdCalendar(calendarId);
  } catch (error) {
    console.error("[family] household calendar refresh failed", calendarId, error);
    return { error: "We couldn’t read that calendar just now." };
  }

  refresh();
  return result.error ? { error: result.error } : { ok: true };
}

/** Unlink a shared calendar. Its cached occurrences cascade away with it. */
export async function deleteHouseholdCalendar(
  _prev: FamilyState,
  formData: FormData
): Promise<FamilyState> {
  const calendarId = text(formData, "calendar_id");
  if (!calendarId) return { error: "Missing calendar." };

  const supabase = await createClient();
  const caller = await resolveCaller(supabase);
  if (!caller.ok) return { error: caller.error };

  const { error } = await supabase
    .from("household_calendars")
    .delete()
    .eq("id", calendarId)
    .eq("household_id", caller.householdId);
  if (error) return { error: error.message };

  refresh();
  return { ok: true };
}

// --- key dates -----------------------------------------------------------

export async function saveEvent(
  _prev: FamilyState,
  formData: FormData
): Promise<FamilyState> {
  const eventId = text(formData, "event_id");
  const title = text(formData, "title");
  const eventDate = text(formData, "event_date");
  const eventType = asEventType(text(formData, "event_type") || "home");
  const personId = optional(formData, "person_id");
  const schoolId = optional(formData, "school_id");
  const notes = optional(formData, "notes");

  if (!title) return { error: "Say what the date is for." };
  if (!eventDate) return { error: "Pick a date." };
  if (!isRealDate(eventDate)) return { error: "That isn’t a real date." };
  if (!eventType) return { error: "Choose what kind of date this is." };

  const supabase = await createClient();
  const caller = await resolveCaller(supabase);
  if (!caller.ok) return { error: caller.error };

  if (personId) {
    const personErr = await assertPersonInHousehold(
      supabase,
      caller.householdId,
      personId
    );
    if (personErr) return { error: personErr };
  }
  if (schoolId) {
    const schoolErr = await assertSchoolInHousehold(
      supabase,
      caller.householdId,
      schoolId
    );
    if (schoolErr) return { error: schoolErr };
  }

  const values = {
    title,
    event_date: eventDate,
    event_type: eventType,
    person_id: personId,
    school_id: schoolId,
    notes,
  };

  if (eventId) {
    const { error } = await supabase
      .from("household_events")
      .update(values)
      .eq("id", eventId)
      .eq("household_id", caller.householdId);
    if (error) return { error: error.message };
  } else {
    // Only adding is part of the paid plan: dates already there can still be
    // read, changed and removed on the free one.
    const entitlements = await getEntitlements(caller.householdId, {
      userEmail: caller.userEmail,
    });
    if (!entitlements.canAddFamilyDates) {
      return { error: UPGRADE_MESSAGE.familyDates, upgrade: true };
    }
    const { error, planRequired } = await insertHouseholdEvent(
      supabase,
      entitlements,
      { householdId: caller.householdId, ...values }
    );
    if (planRequired) {
      return { error: UPGRADE_MESSAGE.familyDates, upgrade: true };
    }
    if (error) return { error };
  }

  refresh();
  return { ok: true };
}

export async function deleteEvent(
  _prev: FamilyState,
  formData: FormData
): Promise<FamilyState> {
  const eventId = text(formData, "event_id");
  if (!eventId) return { error: "Missing date." };

  const supabase = await createClient();
  const caller = await resolveCaller(supabase);
  if (!caller.ok) return { error: caller.error };

  const { error } = await supabase
    .from("household_events")
    .delete()
    .eq("id", eventId)
    .eq("household_id", caller.householdId);
  if (error) return { error: error.message };

  refresh();
  return { ok: true };
}
