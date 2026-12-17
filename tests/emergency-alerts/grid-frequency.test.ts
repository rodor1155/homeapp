import { describe, expect, it, vi } from "vitest";
import {
  ELEXON_BMRS_FREQUENCY_URL,
  elexonAttribution,
  gridFrequencyUrl,
  loadGridFrequency,
  parseGridFrequency,
  summariseGridFrequency,
} from "@/lib/emergency-alerts/grid-frequency";

const RESPONSE = JSON.stringify({
  metadata: { datasets: ["FREQ"] },
  data: [
    { measurementTime: "2026-12-17T15:22:45Z", frequency: 50.018 },
    { measurementTime: "2026-12-17T15:23:45Z", frequency: 50.025 },
    { measurementTime: "2026-12-17T15:24:45Z", frequency: 50.021 },
  ],
});

describe("parseGridFrequency", () => {
  it("extracts valid readings sorted oldest first", () => {
    const readings = parseGridFrequency(RESPONSE);
    expect(readings).toHaveLength(3);
    expect(readings[0]).toEqual({
      time: "2026-12-17T15:22:45Z",
      frequencyHz: 50.018,
    });
    expect(readings[2].frequencyHz).toBe(50.021);
  });

  it("skips malformed entries and returns empty on malformed JSON", () => {
    expect(parseGridFrequency("nope")).toHaveLength(0);
    expect(
      parseGridFrequency(JSON.stringify({ data: [{ measurementTime: "x", frequency: "bad" }] })),
    ).toHaveLength(0);
    expect(
      parseGridFrequency(JSON.stringify({ data: [{ measurementTime: null, frequency: 50 }] })),
    ).toHaveLength(0);
  });
});

describe("summariseGridFrequency", () => {
  it("uses the newest observation and computes the range", () => {
    const readings = parseGridFrequency(RESPONSE);
    const metric = summariseGridFrequency(readings)!;
    expect(metric.currentHz).toBe(50.021);
    expect(metric.observedAt).toBe("2026-12-17T15:24:45Z");
    expect(metric.minHz).toBe(50.018);
    expect(metric.maxHz).toBe(50.025);
    expect(metric.history).toHaveLength(3);
  });

  it("returns null for no readings", () => {
    expect(summariseGridFrequency([])).toBeNull();
  });
});

describe("gridFrequencyUrl", () => {
  it("builds the keyless Elexon endpoint with a UTC window", () => {
    const url = gridFrequencyUrl(
      "2026-12-17T14:00:00.000Z",
      "2026-12-17T15:24:00.000Z",
    );
    expect(url).toContain(ELEXON_BMRS_FREQUENCY_URL);
    expect(url).toContain("from=2026-12-17T14%3A00%3A00.000Z");
    expect(url).toContain("to=2026-12-17T15%3A24%3A00.000Z");
    expect(url).toContain("format=json");
  });
});

describe("elexonAttribution", () => {
  it("fills in the actual copyright year", () => {
    expect(elexonAttribution(2026)).toBe(
      "Contains BMRS data © Elexon Limited copyright and database right 2026.",
    );
  });
});

describe("loadGridFrequency", () => {
  const now = new Date("2026-12-17T15:30:00Z");

  it("reports a live informational metric with the required attribution", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(RESPONSE, { status: 200 }));
    const result = await loadGridFrequency(fetch, now);

    expect(result.status).toBe("info");
    expect(result.metric?.currentHz).toBe(50.021);
    expect(result.items).toHaveLength(0);
    expect(result.attributionNote).toBe(elexonAttribution(2026));
    expect(result.attributionUrl).toContain("elexon.co.uk");

    // The request window is the last 30 minutes, in UTC (second precision).
    const url = fetch.mock.calls[0][0] as string;
    expect(url).toContain("data.elexon.co.uk");
    expect(url).toContain("from=2026-12-17T15%3A00%3A00Z");
    expect(url).toContain("to=2026-12-17T15%3A30%3A00Z");
  });

  it("reports outdated when the newest reading is stale", async () => {
    const stale = JSON.stringify({
      data: [{ measurementTime: "2026-12-17T14:00:00Z", frequency: 50.0 }],
    });
    const result = await loadGridFrequency(
      vi.fn().mockResolvedValue(new Response(stale, { status: 200 })),
      now,
    );
    expect(result.status).toBe("outdated");
    expect(result.fallbackUrl).toContain("bmrs.elexon.co.uk");
  });

  it("reports unavailable (never clear) with a fallback on failure or no data", async () => {
    const failed = await loadGridFrequency(
      vi.fn().mockResolvedValue(new Response("", { status: 500 })),
      now,
    );
    expect(failed.status).toBe("unavailable");
    expect(failed.fallbackUrl).toContain("bmrs.elexon.co.uk");
    expect(failed.metric).toBeUndefined();

    const empty = await loadGridFrequency(
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 })),
      now,
    );
    expect(empty.status).toBe("unavailable");
    expect(empty.metric).toBeUndefined();
  });
});
