import "server-only";

import {
  DEFAULT_CALENDAR_REFRESH_DAILY_LIMIT,
  positiveIntFromEnv,
} from "@/lib/calendar-refresh-limits";
import { createAdminClient } from "@/lib/supabase-admin";

/* Durable per-household cap on inbound ICS upstream fetches. lib/rate-limit.ts
 * only lives in one isolate; these counts survive cold starts in Postgres
 * (public.calendar_refresh_daily_usage via consume_calendar_refresh). Days are UTC. */

export type CalendarRefreshQuotaResult = "ok" | "limit" | "unavailable";

export function calendarRefreshDailyLimit(): number {
  return positiveIntFromEnv(
    "CALENDAR_REFRESH_DAILY_LIMIT",
    DEFAULT_CALENDAR_REFRESH_DAILY_LIMIT
  );
}

/**
 * Counts one inbound feed fetch against today's household cap, or refuses it.
 * Cron jobs must not call this — they bypass the budget entirely.
 */
export async function consumeCalendarRefresh(
  householdId: string
): Promise<CalendarRefreshQuotaResult> {
  const limit = calendarRefreshDailyLimit();
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("consume_calendar_refresh", {
      p_household_id: householdId,
      p_daily_limit: limit,
    });
    if (error) {
      console.error("[calendar-refresh] daily cap check failed", error.message);
      return "unavailable";
    }
    if (data === "ok" || data === "limit") return data;
    console.error("[calendar-refresh] daily cap check returned", data);
    return "unavailable";
  } catch (error) {
    console.error("[calendar-refresh] daily cap check threw", error);
    return "unavailable";
  }
}