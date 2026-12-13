// Client-side sessionStorage mirror for the calendar window payload.

import {
  buildCacheEnvelope,
  calendarCacheStorageKey,
  calendarWindowForAnchor,
  mergeCalendarRawPayload,
  parseCacheEnvelope,
  windowIsoBounds,
  type CalendarCacheEnvelope,
} from "@/lib/calendar-window";
import type { CalendarWindowPayload } from "@/lib/calendar-payload";
import { calendarEventDate } from "@/lib/family";
import { parseMonthKey } from "@/lib/calendar-month";

/**
 * Server-first hydration: always paint SSR data; session mirrors are for
 * in-flight client prefetches and tab recovery after TTL, not ahead of the server.
 */
export function resolveInitialCalendarPayload(
  serverPayload: CalendarWindowPayload
): CalendarWindowPayload {
  return serverPayload;
}

export function readCalendarCache(
  householdId: string,
  nowMs: number = Date.now()
): CalendarCacheEnvelope<CalendarWindowPayload> | null {
  if (typeof window === "undefined") return null;
  const key = calendarCacheStorageKey(householdId);
  try {
    const raw = sessionStorage.getItem(key);
    const envelope = parseCacheEnvelope<CalendarWindowPayload>(raw, {
      nowMs,
      requireFresh: true,
    });
    if (!envelope && raw) {
      sessionStorage.removeItem(key);
    }
    return envelope;
  } catch {
    return null;
  }
}

export function writeCalendarCache(
  householdId: string,
  payload: CalendarWindowPayload
): void {
  if (typeof window === "undefined") return;
  try {
    const envelope = buildCacheEnvelope(
      householdId,
      payload.window.anchorYm,
      payload
    );
    sessionStorage.setItem(
      calendarCacheStorageKey(householdId),
      JSON.stringify(envelope)
    );
  } catch {
    /* quota or private mode */
  }
}

export function mergeIntoCalendarCache(
  householdId: string,
  incoming: CalendarWindowPayload
): CalendarWindowPayload {
  const cached = readCalendarCache(householdId);
  if (!cached) {
    writeCalendarCache(householdId, incoming);
    return incoming;
  }
  if (cached.anchorYm === incoming.window.anchorYm) {
    writeCalendarCache(householdId, incoming);
    return incoming;
  }

  const incomingWindow = calendarWindowForAnchor(
    parseMonthKey(incoming.window.anchorYm)
  );
  const bounds = windowIsoBounds(incomingWindow);

  const merged: CalendarWindowPayload = {
    ...mergeCalendarRawPayload(
      cached.payload,
      incoming,
      bounds,
      calendarEventDate
    ),
    fetchedAt: incoming.fetchedAt,
    window: incoming.window,
    loadFault: incoming.loadFault ?? cached.payload.loadFault,
  };
  writeCalendarCache(householdId, merged);
  return merged;
}
