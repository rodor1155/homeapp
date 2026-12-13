import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addsInboundCalendarFeed,
  CALENDAR_FEED_CAP_MESSAGE,
  maxInboundCalendarFeeds,
} from "@/lib/calendar-refresh-limits";

export { CALENDAR_FEED_CAP_MESSAGE };

/** Schools and shared household rows that currently carry a non-empty ICS link. */
export async function countInboundCalendarFeeds(
  supabase: SupabaseClient,
  householdId: string
): Promise<number> {
  const [{ count: schoolCount, error: schoolErr }, { count: calCount, error: calErr }] =
    await Promise.all([
      supabase
        .from("schools")
        .select("id", { count: "exact", head: true })
        .eq("household_id", householdId)
        .not("calendar_url", "is", null)
        .neq("calendar_url", ""),
      supabase
        .from("household_calendars")
        .select("id", { count: "exact", head: true })
        .eq("household_id", householdId)
        .not("calendar_url", "is", null)
        .neq("calendar_url", ""),
    ]);

  if (schoolErr) throw schoolErr;
  if (calErr) throw calErr;
  return (schoolCount ?? 0) + (calCount ?? 0);
}

/** Refuses when linking a new feed would exceed {@link maxInboundCalendarFeeds}. */
export async function assertInboundFeedCapacity(
  supabase: SupabaseClient,
  householdId: string,
  previousUrl: string | null | undefined,
  nextUrl: string | null | undefined
): Promise<string | null> {
  if (!addsInboundCalendarFeed(previousUrl, nextUrl)) return null;
  const linked = await countInboundCalendarFeeds(supabase, householdId);
  if (linked >= maxInboundCalendarFeeds()) {
    return CALENDAR_FEED_CAP_MESSAGE;
  }
  return null;
}