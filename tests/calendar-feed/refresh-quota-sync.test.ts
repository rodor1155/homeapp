import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CALENDAR_FEED_CAP_MESSAGE,
  CALENDAR_REFRESH_DAILY_CAP_MESSAGE,
} from "@/lib/calendar-refresh-limits";

/* school-calendar / household-calendar: user syncs consult Postgres before
   readCalendarFeed(); cron syncs skip the budget. */

const h = vi.hoisted(() => {
  const counters = new Map<string, number>();
  return {
    readCalendarFeed: vi.fn(),
    counters,
    rpcError: { value: null as { message: string } | null },
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name !== "consume_calendar_refresh") {
        throw new Error(`unexpected rpc ${name}`);
      }
      const householdId = String(args.p_household_id);
      const limit = Number(args.p_daily_limit);
      const count = counters.get(householdId) ?? 0;
      if (count >= limit) return { data: "limit", error: null };
      counters.set(householdId, count + 1);
      return { data: "ok", error: null };
    }),
    schoolRow: {
      id: "school-1",
      household_id: "household-1",
      calendar_url: "https://calendar.example.com/school.ics",
      calendar_title: null,
    },
    calendarRow: {
      id: "cal-1",
      household_id: "household-1",
      calendar_url: "https://calendar.example.com/home.ics",
      calendar_title: null,
    },
    adminFrom: vi.fn(),
  };
});

vi.mock("@/lib/ics", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ics")>();
  return {
    ...actual,
    readCalendarFeed: h.readCalendarFeed,
    normaliseCalendarUrl: (url: string) => ({ url }),
  };
});

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) =>
      h.rpcError.value
        ? Promise.resolve({ data: null, error: h.rpcError.value })
        : h.rpc(name, args),
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => {
          if (table === "schools") return { data: h.schoolRow, error: null };
          if (table === "household_calendars") return { data: h.calendarRow, error: null };
          return { data: null, error: null };
        },
        upsert: async () => ({ error: null }),
        update: () => ({ eq: async () => ({ error: null }) }),
        delete: () => ({ eq: async () => ({ error: null }), in: async () => ({ error: null }) }),
      };
      return chain;
    },
  }),
}));

let syncSchool: typeof import("@/lib/school-calendar").syncSchoolCalendar;
let syncHousehold: typeof import("@/lib/household-calendar").syncHouseholdCalendar;

async function loadModules() {
  vi.resetModules();
  ({ syncSchoolCalendar: syncSchool } = await import("@/lib/school-calendar"));
  ({ syncHouseholdCalendar: syncHousehold } = await import("@/lib/household-calendar"));
}

beforeEach(async () => {
  h.counters.clear();
  h.rpcError.value = null;
  h.rpc.mockClear();
  h.readCalendarFeed.mockReset();
  h.readCalendarFeed.mockResolvedValue({ title: "Term", events: [] });
  await loadModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("syncSchoolCalendar refresh quota", () => {
  it("consumes the household budget on user-triggered syncs", async () => {
    vi.stubEnv("CALENDAR_REFRESH_DAILY_LIMIT", "1");
    await loadModules();

    const first = await syncSchool("school-1");
    expect(first.error).toBeNull();
    expect(h.readCalendarFeed).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith("consume_calendar_refresh", {
      p_household_id: "household-1",
      p_daily_limit: 1,
    });

    const second = await syncSchool("school-1");
    expect(second.error).toBe(CALENDAR_REFRESH_DAILY_CAP_MESSAGE);
    expect(h.readCalendarFeed).toHaveBeenCalledTimes(1);
  });

  it("skips the budget when source is cron", async () => {
    vi.stubEnv("CALENDAR_REFRESH_DAILY_LIMIT", "1");
    await loadModules();
    h.counters.set("household-1", 99);

    const result = await syncSchool("school-1", { source: "cron" });
    expect(result.error).toBeNull();
    expect(h.rpc).not.toHaveBeenCalled();
    expect(h.readCalendarFeed).toHaveBeenCalledTimes(1);
  });

  it("does not fetch when the durable counter is unavailable", async () => {
    h.rpcError.value = { message: "function public.consume_calendar_refresh does not exist" };
    const result = await syncSchool("school-1");
    expect(result.error).toMatch(/couldn’t refresh/i);
    expect(h.readCalendarFeed).not.toHaveBeenCalled();
  });
});

describe("syncHouseholdCalendar refresh quota", () => {
  it("returns the same daily cap message for household feeds", async () => {
    vi.stubEnv("CALENDAR_REFRESH_DAILY_LIMIT", "1");
    await loadModules();

    await syncHousehold("cal-1");
    const blocked = await syncHousehold("cal-1");
    expect(blocked.error).toBe(CALENDAR_REFRESH_DAILY_CAP_MESSAGE);
  });
});

describe("assertInboundFeedCapacity (family saves)", () => {
  it("blocks linking when the household is already at the feed cap", async () => {
    vi.stubEnv("MAX_INBOUND_CALENDAR_FEEDS", "2");
    const { assertInboundFeedCapacity } = await import("@/lib/calendar-inbound-feeds");

    const supabase = {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            not: () => ({
              neq: () =>
                Promise.resolve({
                  count: table === "schools" ? 1 : 1,
                  error: null,
                }),
            }),
          }),
        }),
      }),
    };

    const message = await assertInboundFeedCapacity(
      supabase as never,
      "household-1",
      null,
      "https://calendar.example.com/new.ics"
    );
    expect(message).toBe(CALENDAR_FEED_CAP_MESSAGE);
  });
});