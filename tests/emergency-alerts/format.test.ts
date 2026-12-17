import { describe, expect, it } from "vitest";
import {
  forecastClock,
  forecastDayKey,
  forecastDayLabel,
  forecastHourDate,
  formatUkDayClock,
  hoursBetween,
} from "@/lib/emergency-alerts/format";

describe("forecastClock", () => {
  it("renders UTC forecast hours in Europe/London", () => {
    // December: London is on GMT, so the clock matches UTC.
    expect(forecastClock("2026-12-17T00:00")).toBe("00:00");
    expect(forecastClock("2026-12-17T23:30")).toBe("23:30");
    // July: London is on BST (UTC+1), so 11:00 UTC reads 12:00.
    expect(forecastClock("2026-07-17T11:00")).toBe("12:00");
    expect(forecastClock("junk")).toBe("junk");
  });
});

describe("forecastDayKey", () => {
  it("buckets a UTC hour into the Europe/London calendar day", () => {
    expect(forecastDayKey("2026-12-17T00:00")).toBe("2026-12-17");
    // 23:30 UTC on 16 July is already 00:30 BST on 17 July.
    expect(forecastDayKey("2026-07-16T23:30")).toBe("2026-07-17");
  });
});

describe("forecastDayLabel", () => {
  it("formats a day key as weekday + day + month", () => {
    // 17 Dec 2026 is a Thursday.
    expect(forecastDayLabel("2026-12-17")).toBe("Thu 17 Dec");
  });
});

describe("forecastHourDate", () => {
  it("treats offset-less Open-Meteo hours as UTC", () => {
    const date = forecastHourDate("2026-12-17T14:00");
    expect(date?.toISOString()).toBe("2026-12-17T14:00:00.000Z");
    expect(forecastHourDate("junk")).toBeNull();
  });
});

describe("hoursBetween", () => {
  it("measures fractional hours and guards unparseable input", () => {
    expect(hoursBetween("2026-12-17T00:00:00Z", "2026-12-17T06:00:00Z")).toBe(6);
    expect(hoursBetween("junk", "2026-12-17T06:00:00Z")).toBe(
      Number.POSITIVE_INFINITY,
    );
  });
});

describe("formatUkDayClock", () => {
  it("formats a timestamp and falls back to raw text", () => {
    expect(formatUkDayClock("2026-12-17T09:05:00Z")).toContain("17 Dec");
    expect(formatUkDayClock("garbage")).toBe("garbage");
  });
});
