import { describe, expect, it, vi } from "vitest";
import {
  loadMetOffice,
  metOfficeRegionLabel,
  metOfficeSeverity,
  parseMetOfficeRss,
} from "@/lib/emergency-alerts/met-office";

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Met Office warnings for UK</title>
    <item>
      <title>Red warning of wind</title>
      <description>Extremely strong winds are expected on Thursday.</description>
      <link>https://www.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings#?date=1</link>
      <guid>red-wind-1</guid>
      <pubDate>Thu, 17 Dec 2026 09:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Yellow warning of ice</title>
      <description>Icy patches on untreated surfaces.</description>
      <link>https://www.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings#?date=2</link>
      <guid>yellow-ice-2</guid>
      <pubDate>Thu, 17 Dec 2026 08:00:00 GMT</pubDate>
    </item>
  </channel>
</rss>`;

const EMPTY = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Met Office warnings for UK</title></channel></rss>`;

function feedFetch(body: string) {
  return vi.fn().mockImplementation(() =>
    Promise.resolve(new Response(body, { status: 200 })),
  );
}

describe("metOfficeSeverity", () => {
  it("maps red/amber/yellow, defaults to info", () => {
    expect(metOfficeSeverity("Red warning of wind")).toBe("severe");
    expect(metOfficeSeverity("Amber warning")).toBe("warning");
    expect(metOfficeSeverity("yellow warning of ice")).toBe("alert");
    expect(metOfficeSeverity("wind")).toBe("info");
  });

  it("matches colours on word boundaries only", () => {
    expect(metOfficeSeverity("hundred people")).toBe("info");
    expect(metOfficeSeverity("a red warning")).toBe("severe");
    expect(metOfficeSeverity("RED")).toBe("severe");
    expect(metOfficeSeverity("amber warning")).toBe("warning");
    expect(metOfficeSeverity("yellow warning")).toBe("alert");
  });
});

describe("parseMetOfficeRss", () => {
  it("extracts items with id, title, description, link", () => {
    const items = parseMetOfficeRss(FEED);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: "red-wind-1",
      title: "Red warning of wind",
      link: "https://www.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings#?date=1",
    });
    expect(items[1].title).toBe("Yellow warning of ice");
  });

  it("returns no items for an empty channel", () => {
    expect(parseMetOfficeRss(EMPTY)).toHaveLength(0);
  });
});

describe("loadMetOffice", () => {
  it("folds national + regional items with the right scope and sorts by severity", async () => {
    const regional = FEED.replace(
      "Red warning of wind",
      "Amber warning of snow",
    )
      .replace("red-wind-1", "amber-snow-3")
      .replace("Yellow warning of ice", "Amber warning of rain")
      .replace("yellow-ice-2", "amber-rain-4");
    const fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/Region/UK")) return Promise.resolve(new Response(FEED, { status: 200 }));
      return Promise.resolve(new Response(regional, { status: 200 }));
    });

    const result = await loadMetOffice("se", fetch);
    expect(result.status).toBe("active");
    expect(result.items).toHaveLength(4);
    // Severe (red) first.
    expect(result.items[0].severity).toBe("severe");
    // Regional items carry the region label.
    expect(result.items.some((i) => i.scope === "regional" && i.area === "London & South East England")).toBe(true);
  });

  it("dedupes a warning that appears in both the UK and region feeds", async () => {
    // The region feed repeats one of the UK items verbatim (same guid).
    const fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/Region/UK")) return Promise.resolve(new Response(FEED, { status: 200 }));
      return Promise.resolve(new Response(FEED, { status: 200 }));
    });

    const result = await loadMetOffice("se", fetch);
    expect(result.status).toBe("active");
    const redIds = result.items.filter((i) => i.id === "red-wind-1");
    expect(redIds).toHaveLength(1);
  });

  it("reports clear with a calm note when there are no warnings", async () => {
    const fetch = feedFetch(EMPTY);
    const result = await loadMetOffice("se", fetch);
    expect(result.status).toBe("clear");
    expect(result.items).toHaveLength(0);
    expect(result.message).toContain("No Met Office warnings");
  });

  it("reports unavailable when both feeds fail", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("", { status: 502 }));
    const result = await loadMetOffice("se", fetch);
    expect(result.status).toBe("unavailable");
    expect(result.fallbackUrl).toContain("metoffice.gov.uk");
  });

  it("reports unavailable (not clear) on an HTML page", async () => {
    const html = `<!DOCTYPE html><html><body>Error</body></html>`;
    const fetch = feedFetch(html);
    const result = await loadMetOffice("se", fetch);
    expect(result.status).toBe("unavailable");
    expect(result.items).toHaveLength(0);
  });

  it("reports unavailable (not clear) on a partial failure, keeping what it read", async () => {
    const fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/Region/UK")) return Promise.resolve(new Response(FEED, { status: 200 }));
      return Promise.resolve(new Response("", { status: 500 }));
    });

    const result = await loadMetOffice("se", fetch);
    expect(result.status).toBe("unavailable");
    // The national warnings are still shown, just not presented as complete.
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.every((i) => i.scope === "national")).toBe(true);
  });
});

describe("metOfficeRegionLabel", () => {
  it("labels known codes and falls back to the code", () => {
    expect(metOfficeRegionLabel("se")).toBe("London & South East England");
    expect(metOfficeRegionLabel("nope")).toBe("nope");
  });
});
