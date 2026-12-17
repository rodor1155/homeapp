import { describe, expect, it, vi } from "vitest";
import {
  FLOOD_NEARBY_RADIUS_KM,
  loadFloodEngland,
  loadFloodNearby,
  loadFloodNi,
  loadFloodScotland,
  loadFloodWales,
  parseEaFloods,
} from "@/lib/emergency-alerts/flood";
import { locationById } from "@/lib/emergency-alerts/locations";

const EA_JSON = JSON.stringify({
  items: [
    {
      "@id": "http://environment.data.gov.uk/flood-monitoring/id/floods/SEV1",
      description: "River Test",
      eaAreaName: "Hampshire",
      floodAreaID: "SEV1",
      message: "Severe flooding is expected. Act now.",
      severity: "Severe Flood Warning",
      severityLevel: 1,
      timeRaised: "2026-12-17T08:00:00",
      timeSeverityChanged: "2026-12-17T08:00:00",
    },
    {
      description: "River Avon",
      floodAreaID: "WARN2",
      eaAreaName: "Bristol",
      severity: "Flood Warning",
      severityLevel: 2,
      timeRaised: "2026-12-17T07:00:00",
      message: "Flooding is possible. Be prepared.",
    },
    {
      description: "Upper Colne",
      floodAreaID: "ALERT3",
      severity: "Flood Alert",
      severityLevel: 3,
      timeRaised: "2026-12-17T06:00:00",
    },
    {
      description: "River Dove",
      floodAreaID: "CLEARED4",
      severity: "Warning no longer in force",
      severityLevel: 4,
      timeRaised: "2026-12-16T06:00:00",
    },
  ],
});

describe("parseEaFloods", () => {
  it("maps levels 1–3 to severities, counts level 4 as cleared, and sorts", () => {
    const parsed = parseEaFloods(EA_JSON);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.clearedCount).toBe(1);
    expect(parsed.items).toHaveLength(3);
    expect(parsed.items[0].severity).toBe("severe");
    expect(parsed.items[0].headline).toBe("Severe Flood Warning");
    expect(parsed.items[0].area).toContain("River Test");
    expect(parsed.items[0].area).toContain("Hampshire");
    expect(parsed.items[0].link).toContain("check-for-flooding");
  });

  it("ignores unrecognised levels", () => {
    const parsed = parseEaFloods(
      JSON.stringify({ items: [{ description: "X", severityLevel: 9 }] }),
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.items).toHaveLength(0);
  });

  it("reports malformed JSON and missing items as failures, not clear", () => {
    expect(parseEaFloods("not json")).toEqual({
      ok: false,
      reason: "malformed-json",
    });
    expect(parseEaFloods(JSON.stringify({ nope: true }))).toEqual({
      ok: false,
      reason: "missing-items",
    });
  });
});

describe("loadFloodEngland", () => {
  it("reports clear with no warnings and notes cleared ones", async () => {
    const onlyCleared = JSON.stringify({
      items: [
        {
          description: "River Dove",
          floodAreaID: "CLEARED4",
          severity: "Warning no longer in force",
          severityLevel: 4,
        },
      ],
    });
    const result = await loadFloodEngland(
      vi.fn().mockResolvedValue(new Response(onlyCleared, { status: 200 })),
    );
    expect(result.status).toBe("clear");
    expect(result.items).toHaveLength(0);
    expect(result.message).toContain("No flood warnings");
    expect(result.message).toContain("recently lifted");
  });

  it("reports active when warnings are in force", async () => {
    const result = await loadFloodEngland(
      vi.fn().mockResolvedValue(new Response(EA_JSON, { status: 200 })),
    );
    expect(result.status).toBe("active");
    expect(result.items).toHaveLength(3);
  });

  it("reports unavailable when the API fails", async () => {
    const result = await loadFloodEngland(
      vi.fn().mockResolvedValue(new Response("", { status: 500 })),
    );
    expect(result.status).toBe("unavailable");
    expect(result.fallbackUrl).toContain("check-for-flooding");
  });

  it("reports unavailable (not clear) on malformed JSON", async () => {
    const result = await loadFloodEngland(
      vi.fn().mockResolvedValue(new Response("not json", { status: 200 })),
    );
    expect(result.status).toBe("unavailable");
    expect(result.items).toHaveLength(0);
  });
});

describe("loadFloodNearby", () => {
  it("scopes the EA query to the area radius and labels the radius", async () => {
    let requested = "";
    const fetch = vi.fn().mockImplementation((url: string) => {
      requested = url;
      return Promise.resolve(
        new Response(JSON.stringify({ items: [] }), { status: 200 }),
      );
    });

    const result = await loadFloodNearby(locationById("surrey"), fetch);

    expect(requested).toContain("environment.data.gov.uk/flood-monitoring/id/floods");
    expect(requested).toContain("lat=51.3");
    expect(requested).toContain("long=-0.3");
    expect(requested).toContain(`dist=${FLOOD_NEARBY_RADIUS_KM}`);
    expect(result.label).toBe(`Flood warnings within ${FLOOD_NEARBY_RADIUS_KM} km`);
    expect(result.status).toBe("clear");
  });

  it("reports active when there are nearby warnings", async () => {
    const result = await loadFloodNearby(
      locationById("surrey"),
      vi.fn().mockResolvedValue(new Response(EA_JSON, { status: 200 })),
    );
    expect(result.status).toBe("active");
  });
});

describe("fallback flood sources", () => {
  it("wales/scotland/ni are clearly-labelled official links", () => {
    expect(loadFloodWales().status).toBe("unavailable");
    expect(loadFloodWales().fallbackUrl).toContain("naturalresources.wales");

    expect(loadFloodScotland().fallbackUrl).toContain("sepa.org.uk");

    expect(loadFloodNi().provider).toBe("nidirect");
    expect(loadFloodNi().fallbackUrl).toContain("nidirect.gov.uk");
  });
});
