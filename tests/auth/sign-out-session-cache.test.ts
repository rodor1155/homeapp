// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CALENDAR_CACHE_VERSION,
  calendarCacheStorageKey,
  calendarFeedSessionStorageKeyPrefix,
} from "@/lib/calendar-window";
import {
  clearCalendarSessionCache,
  isCalendarSessionStorageKey,
} from "@/lib/clear-calendar-session-cache";
import {
  clearClientCachesAfterSignOut,
  isSignOutResponse,
  postSignOut,
} from "@/lib/sign-out-client";

const HOUSEHOLD_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const HOUSEHOLD_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

const OTHER_KEYS = {
  appstore: "hearth-appstore-synced",
  nativeOauth: "hearth-native-oauth-handled:abc",
  viewMode: "homeapp.viewMode",
} as const;

function sampleEnvelope(householdId: string) {
  return JSON.stringify({
    version: CALENDAR_CACHE_VERSION,
    householdId,
    fetchedAt: "2026-01-01T00:00:00.000Z",
    anchorYm: "2026-01",
    payload: {
      people: [],
      schools: [
        {
          id: "school-1",
          calendar_url: "https://calendar.google.com/ical/secret/basic.ics",
        },
      ],
      events: [],
      schoolDates: [],
      calendars: [],
      sharedDates: [],
      timetableSlots: [],
      askHomeByEventId: {},
      fetchedAt: "2026-01-01T00:00:00.000Z",
      window: { anchorYm: "2026-01", startYm: "2025-12", endYm: "2026-04" },
      loadFault: null,
    },
  });
}

afterEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("isCalendarSessionStorageKey", () => {
  it("matches versioned calendar payload and feed-session prefixes only", () => {
    expect(isCalendarSessionStorageKey(calendarCacheStorageKey(HOUSEHOLD_A))).toBe(
      true
    );
    expect(
      isCalendarSessionStorageKey(
        `${calendarFeedSessionStorageKeyPrefix()}link-draft`
      )
    ).toBe(true);
    expect(isCalendarSessionStorageKey(OTHER_KEYS.appstore)).toBe(false);
    expect(isCalendarSessionStorageKey(OTHER_KEYS.nativeOauth)).toBe(false);
  });
});

describe("clearCalendarSessionCache", () => {
  it("removes every household calendar mirror and leaves unrelated session keys", () => {
    sessionStorage.setItem(calendarCacheStorageKey(HOUSEHOLD_A), sampleEnvelope(HOUSEHOLD_A));
    sessionStorage.setItem(calendarCacheStorageKey(HOUSEHOLD_B), sampleEnvelope(HOUSEHOLD_B));
    sessionStorage.setItem(
      `${calendarFeedSessionStorageKeyPrefix()}family-google`,
      "https://calendar.google.com/ical/secret/basic.ics"
    );
    sessionStorage.setItem(OTHER_KEYS.appstore, "synced-print");
    sessionStorage.setItem(OTHER_KEYS.nativeOauth, "1");
    localStorage.setItem(OTHER_KEYS.viewMode, "child");

    clearCalendarSessionCache();

    expect(sessionStorage.getItem(calendarCacheStorageKey(HOUSEHOLD_A))).toBeNull();
    expect(sessionStorage.getItem(calendarCacheStorageKey(HOUSEHOLD_B))).toBeNull();
    expect(
      sessionStorage.getItem(
        `${calendarFeedSessionStorageKeyPrefix()}family-google`
      )
    ).toBeNull();
    expect(sessionStorage.getItem(OTHER_KEYS.appstore)).toBe("synced-print");
    expect(sessionStorage.getItem(OTHER_KEYS.nativeOauth)).toBe("1");
    expect(localStorage.getItem(OTHER_KEYS.viewMode)).toBe("child");
  });
});

describe("postSignOut", () => {
  it("does not clear calendar session data when the server rejects sign-out", async () => {
    sessionStorage.setItem(calendarCacheStorageKey(HOUSEHOLD_A), sampleEnvelope(HOUSEHOLD_A));

    const fetchMock = vi.fn().mockResolvedValue(
      new Response("Unauthorized", { status: 401 })
    );

    const outcome = await postSignOut(fetchMock);
    expect(outcome.status).toBe("failed");
    expect(isSignOutResponse(new Response(null, { status: 401 }))).toBe(false);
    expect(sessionStorage.getItem(calendarCacheStorageKey(HOUSEHOLD_A))).not.toBeNull();
  });

  it("clears calendar payloads only after a successful sign-out response", async () => {
    sessionStorage.setItem(calendarCacheStorageKey(HOUSEHOLD_A), sampleEnvelope(HOUSEHOLD_A));
    sessionStorage.setItem(OTHER_KEYS.appstore, "synced-print");

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 303,
        headers: { Location: "/sign-in" },
      })
    );

    const outcome = await postSignOut(fetchMock);
    expect(outcome.status).toBe("signed-out");
    expect(sessionStorage.getItem(calendarCacheStorageKey(HOUSEHOLD_A))).not.toBeNull();

    await clearClientCachesAfterSignOut();

    expect(sessionStorage.getItem(calendarCacheStorageKey(HOUSEHOLD_A))).toBeNull();
    expect(sessionStorage.getItem(OTHER_KEYS.appstore)).toBe("synced-print");
  });
});