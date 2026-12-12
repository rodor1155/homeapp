import { describe, expect, it } from "vitest";

import { isPrivateAddress, normaliseCalendarUrl } from "@/lib/ics";

describe("calendar feed private address checks", () => {
  it.each([
    ["127.0.0.1"],
    ["10.0.0.5"],
    ["192.168.0.1"],
    ["169.254.22.1"],
    ["::ffff:7f00:1"],
    ["::ffff:a00:1"],
    ["::ffff:0:a00:1"],
    ["[::ffff:7f00:1]"],
    ["::ffff:169.254.1.1"],
    ["::ffff:a9fe:101"],
    ["::ffff:c0a8:101"],
    ["::1"],
    ["fe80::1"],
    ["fc00::1"],
  ])("blocks %s", (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each([
    ["8.8.8.8"],
    ["1.1.1.1"],
    ["2001:4860:4860::8888"],
    ["[2001:4860:4860::8888]"],
    ["2606:4700:4700::1111"],
  ])("allows public %s", (address) => {
    expect(isPrivateAddress(address)).toBe(false);
  });
});

describe("normaliseCalendarUrl host literals", () => {
  const blocked = "That link points somewhere we can’t reach.";

  it.each([
    "https://127.0.0.1/calendar.ics",
    "https://[::ffff:127.0.0.1]/calendar.ics",
    "https://[::ffff:7f00:1]/calendar.ics",
    "https://[::ffff:10.0.0.1]/calendar.ics",
    "https://[::ffff:169.254.1.1]/calendar.ics",
    "https://[::ffff:192.168.1.1]/calendar.ics",
    "https://[::1]/calendar.ics",
    "https://[fe80::1]/calendar.ics",
  ])("rejects %s at store time", (raw) => {
    const result = normaliseCalendarUrl(raw);
    expect(result).toEqual({ error: blocked });
  });

  it.each([
    "https://8.8.8.8/calendar.ics",
    "https://[2001:4860:4860::8888]/calendar.ics",
    "https://calendar.google.com/calendar/ical/example/public/basic.ics",
  ])("accepts public feed %s", (raw) => {
    const result = normaliseCalendarUrl(raw);
    expect(result).toHaveProperty("url");
    if ("url" in result) {
      expect(result.url).toMatch(/^https:\/\//);
    }
  });
});