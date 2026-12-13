// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CALENDAR_SESSION_CACHE_TTL_MS,
  buildCacheEnvelope,
  calendarCacheStorageKey,
  isCalendarCacheEnvelopeFresh,
  mergeCalendarRawPayload,
  parseCacheEnvelope,
} from "@/lib/calendar-window";
import {
  mergeIntoCalendarCache,
  readCalendarCache,
  resolveInitialCalendarPayload,
  writeCalendarCache,
} from "@/lib/calendar-cache";
import type { CalendarWindowPayload } from "@/lib/calendar-payload";

const HOUSEHOLD_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

function minimalPayload(
  overrides: Partial<CalendarWindowPayload> = {}
): CalendarWindowPayload {
  return {
    people: [],
    schools: [],
    events: [],
    schoolDates: [],
    calendars: [],
    sharedDates: [],
    timetableSlots: [],
    askHomeByEventId: {},
    fetchedAt: "2026-06-15T12:00:00.000Z",
    window: {
      anchorYm: "2026-06",
      startYm: "2026-05",
      endYm: "2026-09",
    },
    loadFault: null,
    ...overrides,
  };
}

afterEach(() => {
  sessionStorage.clear();
  vi.useRealTimers();
});

describe("parseCacheEnvelope freshness", () => {
  it("rejects envelopes older than the session TTL", () => {
    const now = Date.parse("2026-06-15T12:00:00.000Z");
    const envelope = buildCacheEnvelope(
      HOUSEHOLD_ID,
      "2026-06",
      minimalPayload(),
      new Date(now - CALENDAR_SESSION_CACHE_TTL_MS - 1).toISOString()
    );
    expect(
      parseCacheEnvelope(JSON.stringify(envelope), {
        nowMs: now,
        requireFresh: true,
      })
    ).toBeNull();
    expect(isCalendarCacheEnvelopeFresh(envelope, now)).toBe(false);
  });

  it("accepts fresh envelopes and ignores v1 keys", () => {
    const now = Date.parse("2026-06-15T12:00:00.000Z");
    const envelope = buildCacheEnvelope(
      HOUSEHOLD_ID,
      "2026-06",
      minimalPayload(),
      new Date(now).toISOString()
    );
    expect(
      parseCacheEnvelope(JSON.stringify(envelope), {
        nowMs: now,
        requireFresh: true,
      })
    ).not.toBeNull();
    expect(
      parseCacheEnvelope(
        JSON.stringify({ ...envelope, version: 1 }),
        { nowMs: now, requireFresh: true }
      )
    ).toBeNull();
  });
});

describe("resolveInitialCalendarPayload", () => {
  it("always prefers the server payload over a fresh session mirror", () => {
    const server = minimalPayload({
      events: [],
      fetchedAt: "2026-06-15T12:00:00.000Z",
    });
    writeCalendarCache(
      HOUSEHOLD_ID,
      minimalPayload({
        events: [
          {
            id: "e-zombie",
            title: "Zombie",
            event_date: "2026-06-02",
            event_type: "home",
            person_id: null,
            school_id: null,
            notes: null,
          },
        ],
        fetchedAt: "2026-06-15T13:00:00.000Z",
      })
    );
    expect(readCalendarCache(HOUSEHOLD_ID)?.payload.events).toHaveLength(1);
    expect(resolveInitialCalendarPayload(server)).toEqual(server);
  });
});

describe("readCalendarCache", () => {
  it("drops stale sessionStorage entries on read", () => {
    const key = calendarCacheStorageKey(HOUSEHOLD_ID);
    const stale = buildCacheEnvelope(
      HOUSEHOLD_ID,
      "2026-06",
      minimalPayload(),
      "2020-01-01T00:00:00.000Z"
    );
    sessionStorage.setItem(key, JSON.stringify(stale));
    expect(readCalendarCache(HOUSEHOLD_ID)).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();
  });
});

describe("mergeCalendarRawPayload", () => {
  const calendarEventDate = (startsAt: string) =>
    startsAt.slice(0, 10);

  it("does not resurrect deleted household events from an older cache", () => {
    const base = minimalPayload({
      events: [
        {
          id: "e-deleted",
          title: "Gone",
          event_date: "2026-06-10",
          event_type: "home",
          person_id: null,
          school_id: null,
          notes: null,
        },
      ],
    });
    const incoming = minimalPayload({ events: [] });
  const merged = mergeCalendarRawPayload(
      base,
      incoming,
      { from: "2026-05-01", to: "2026-09-30" },
      calendarEventDate
    );
    expect(merged.events).toEqual([]);
  });

  it("keeps ICS rows outside the incoming window and replaces rows inside it", () => {
    const base = minimalPayload({
      schoolDates: [
        {
          id: "sd-old",
          school_id: "s1",
          title: "May trip",
          starts_at: "2026-05-10T00:00:00.000Z",
          ends_at: null,
          all_day: true,
          location: null,
          description: null,
          url: null,
        },
        {
          id: "sd-removed-in-overlap",
          school_id: "s1",
          title: "Removed",
          starts_at: "2026-09-01T00:00:00.000Z",
          ends_at: null,
          all_day: true,
          location: null,
          description: null,
          url: null,
        },
      ],
    });
    const incoming = minimalPayload({
      window: {
        anchorYm: "2026-09",
        startYm: "2026-08",
        endYm: "2026-12",
      },
      schoolDates: [
        {
          id: "sd-new",
          school_id: "s1",
          title: "Autumn term",
          starts_at: "2026-09-05T00:00:00.000Z",
          ends_at: null,
          all_day: true,
          location: null,
          description: null,
          url: null,
        },
      ],
    });
    const merged = mergeCalendarRawPayload(
      base,
      incoming,
      { from: "2026-08-01", to: "2026-12-31" },
      calendarEventDate
    );
    expect(merged.schoolDates.map((r) => r.id).sort()).toEqual([
      "sd-new",
      "sd-old",
    ]);
  });
});

describe("mergeIntoCalendarCache", () => {
  it("replaces the cache when the anchor month matches instead of union-merging", () => {
    writeCalendarCache(
      HOUSEHOLD_ID,
      minimalPayload({
        events: [
          {
            id: "e-zombie",
            title: "Zombie",
            event_date: "2026-06-02",
            event_type: "home",
            person_id: null,
            school_id: null,
            notes: null,
          },
        ],
      })
    );
    const next = mergeIntoCalendarCache(
      HOUSEHOLD_ID,
      minimalPayload({ events: [] })
    );
    expect(next.events).toEqual([]);
  });
});