import { describe, expect, it, vi } from "vitest";
import {
  loadFloodEngland,
  loadFloodNi,
  loadFloodScotland,
  loadFloodWales,
  parseEaFloods,
} from "@/lib/emergency-alerts/flood";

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
    const { items, clearedCount } = parseEaFloods(EA_JSON);
    expect(clearedCount).toBe(1);
    expect(items).toHaveLength(3);
    expect(items[0].severity).toBe("severe");
    expect(items[0].headline).toBe("Severe Flood Warning");
    expect(items[0].area).toContain("River Test");
    expect(items[0].area).toContain("Hampshire");
    expect(items[0].link).toContain("check-for-flooding");
  });

  it("ignores unrecognised levels", () => {
    const { items } = parseEaFloods(
      JSON.stringify({ items: [{ description: "X", severityLevel: 9 }] }),
    );
    expect(items).toHaveLength(0);
  });

  it("returns empty on malformed JSON", () => {
    expect(parseEaFloods("not json").items).toHaveLength(0);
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

  it("reports unavailable when the API fails", async () => {
    const result = await loadFloodEngland(
      vi.fn().mockResolvedValue(new Response("", { status: 500 })),
    );
    expect(result.status).toBe("unavailable");
    expect(result.fallbackUrl).toContain("check-for-flooding");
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
