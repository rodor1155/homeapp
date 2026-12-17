import { describe, expect, it } from "vitest";
import {
  forecastClock,
  forecastDayLabel,
  formatUkDayClock,
  hoursBetween,
} from "@/lib/emergency-alerts/format";

describe("forecastClock", () => {
  it("slices the clock from an Open-Meteo local time without shifting it", () => {
    expect(forecastClock("2026-12-17T00:00")).toBe("00:00");
    expect(forecastClock("2026-12-17T23:30")).toBe("23:30");
    expect(forecastClock("junk")).toBe("junk");
  });
});

describe("forecastDayLabel", () => {
  it("formats a date part as weekday + day + month", () => {
    // 17 Dec 2026 is a Thursday.
    expect(forecastDayLabel("2026-12-17T09:00")).toBe("Thu 17 Dec");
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
