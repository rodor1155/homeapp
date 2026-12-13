import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addsInboundCalendarFeed,
  CALENDAR_FEED_CAP_MESSAGE,
  CALENDAR_REFRESH_DAILY_CAP_MESSAGE,
  DEFAULT_MAX_INBOUND_CALENDAR_FEEDS,
  maxInboundCalendarFeeds,
} from "@/lib/calendar-refresh-limits";

const MIGRATION = readFileSync(
  fileURLToPath(
    new URL(
      "../../supabase/migrations/20261213093000_calendar_refresh_throttle.sql",
      import.meta.url
    )
  ),
  "utf8"
);

const SQL = MIGRATION.replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase();

describe("calendar refresh limits (pure)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("treats only empty-to-linked URL changes as a new inbound feed", () => {
    expect(addsInboundCalendarFeed(null, null)).toBe(false);
    expect(addsInboundCalendarFeed("  ", "https://example.com/a.ics")).toBe(true);
    expect(addsInboundCalendarFeed("https://example.com/a.ics", "https://b.com/b.ics")).toBe(
      false
    );
    expect(addsInboundCalendarFeed("https://example.com/a.ics", null)).toBe(false);
  });

  it("reads MAX_INBOUND_CALENDAR_FEEDS from the environment with a safe default", () => {
    expect(maxInboundCalendarFeeds()).toBe(DEFAULT_MAX_INBOUND_CALENDAR_FEEDS);
    vi.stubEnv("MAX_INBOUND_CALENDAR_FEEDS", "3");
    expect(maxInboundCalendarFeeds()).toBe(3);
    vi.stubEnv("MAX_INBOUND_CALENDAR_FEEDS", "0");
    expect(maxInboundCalendarFeeds()).toBe(DEFAULT_MAX_INBOUND_CALENDAR_FEEDS);
  });

  it("exposes household-facing cap copy", () => {
    expect(CALENDAR_FEED_CAP_MESSAGE).toMatch(/maximum/i);
    expect(CALENDAR_REFRESH_DAILY_CAP_MESSAGE).toMatch(/tomorrow/i);
  });
});

describe("migration 20261213093000_calendar_refresh_throttle", () => {
  it("locks the usage table to service_role and exposes consume_calendar_refresh", () => {
    expect(SQL).toContain("create table if not exists public.calendar_refresh_daily_usage");
    expect(SQL).toContain(
      "revoke all on public.calendar_refresh_daily_usage from anon, authenticated"
    );
    expect(SQL).toContain(
      "grant all on public.calendar_refresh_daily_usage to service_role"
    );
    expect(SQL).toContain("create or replace function public.consume_calendar_refresh(");
    expect(SQL).toContain("return 'limit';");
    expect(SQL).toContain("return 'ok';");
    expect(SQL).toContain(
      "revoke all on function public.consume_calendar_refresh(uuid, integer) from public, anon, authenticated"
    );
    expect(SQL).toContain(
      "grant execute on function public.consume_calendar_refresh(uuid, integer) to service_role"
    );
    expect(SQL).not.toMatch(
      /grant execute on function public\.consume_calendar_refresh[^;]*(anon|authenticated)/
    );
  });
});