/* Caps on inbound ICS calendar feeds and how often a household may re-fetch them.
 * Pure helpers and constants only — safe to import from tests without server-only. */

/** Linked school + shared household feeds with a non-empty calendar_url. */
export const DEFAULT_MAX_INBOUND_CALENDAR_FEEDS = 10;

/** Upstream ICS reads triggered by a signed-in household (Refresh, save-with-sync). */
export const DEFAULT_CALENDAR_REFRESH_DAILY_LIMIT = 40;

export const CALENDAR_FEED_CAP_MESSAGE =
  "This household already has the maximum number of linked calendars — remove one before adding another.";

export const CALENDAR_REFRESH_DAILY_CAP_MESSAGE =
  "That’s enough calendar refreshes for today — try again tomorrow.";

export function positiveIntFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function maxInboundCalendarFeeds(): number {
  return positiveIntFromEnv(
    "MAX_INBOUND_CALENDAR_FEEDS",
    DEFAULT_MAX_INBOUND_CALENDAR_FEEDS
  );
}

/** True when the save turns a feed off or changes an existing link, not when it adds a new one. */
export function addsInboundCalendarFeed(
  previousUrl: string | null | undefined,
  nextUrl: string | null | undefined
): boolean {
  const had = (previousUrl ?? "").trim();
  const has = (nextUrl ?? "").trim();
  return !had && Boolean(has);
}