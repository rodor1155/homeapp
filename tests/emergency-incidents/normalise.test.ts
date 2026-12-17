import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildTopIssues,
  classifyRegion,
  clip,
  dedupe,
  normaliseEonet,
  normaliseUsgs,
  placeFromUsgs,
  reasonFor,
  sanitiseLink,
  type EonetResponse,
  type UsgsResponse,
} from "@/lib/emergency-incidents/normalise";
import { MAX_TOP_ISSUES } from "@/lib/emergency-incidents/types";

function readFixture(name: string) {
  return readFileSync(
    fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)),
    "utf8",
  );
}

const usgs = JSON.parse(readFixture("usgs.json")) as UsgsResponse;
const eonet = JSON.parse(readFixture("eonet.json")) as EonetResponse;

describe("sanitiseLink (safe external links)", () => {
  it("keeps https links on trusted hosts", () => {
    expect(sanitiseLink("https://earthquake.usgs.gov/event/us7000u61t")).toContain("https://");
    expect(sanitiseLink("https://eonet.gsfc.nasa.gov/api/v3/events/EONET_1")).toContain("https://");
    expect(sanitiseLink("https://www.metoc.navy.mil/jtwc/products/x")).toContain("https://");
    expect(sanitiseLink("https://www.gdacs.org")).toContain("https://");
  });

  it("drops non-https, credentials, junk and untrusted hosts", () => {
    expect(sanitiseLink("http://earthquake.usgs.gov/event/x")).toBeNull();
    expect(sanitiseLink("javascript:alert(1)")).toBeNull();
    expect(sanitiseLink("https://user:pass@usgs.gov/x")).toBeNull();
    expect(sanitiseLink("https://example.com/news")).toBeNull();
    expect(sanitiseLink("https://bbc.co.uk/story")).toBeNull();
    expect(sanitiseLink(null)).toBeNull();
    expect(sanitiseLink(42)).toBeNull();
  });
});

describe("normaliseUsgs", () => {
  it("maps each significant earthquake to an incident with a stable id", () => {
    const incidents = normaliseUsgs(usgs);
    expect(incidents).toHaveLength(2);
    const china = incidents.find((incident) => incident.id === "usgs:us7000u61t");
    expect(china).toBeTruthy();
    expect(china?.category).toBe("earthquake");
    expect(china?.magnitude).toBe(5.4);
    expect(china?.magnitudeKind).toBe("magnitude");
    expect(china?.place).toBe("Dingxi, China");
    expect(china?.region).toBe("asia");
    expect(china?.sources[0]?.url).toContain("earthquake.usgs.gov");
    // The Alaska quake carries a tsunami flag factually in its summary.
    const alaska = incidents.find((incident) => incident.id === "usgs:aka2fake1");
    expect(alaska?.summary).toContain("tsunami flag");
  });
});

describe("normaliseEonet", () => {
  it("normalises open events and ignores closed ones", () => {
    const incidents = normaliseEonet(eonet);
    // 5 fixture events, 1 closed → 4 survivors.
    expect(incidents).toHaveLength(4);
    expect(incidents.some((incident) => incident.id === "eonet:EONET_27093")).toBe(false);
  });

  it("derives storm wind speed from geometry", () => {
    const cyclone = normaliseEonet(eonet).find(
      (incident) => incident.id === "eonet:EONET_27088",
    );
    expect(cyclone?.category).toBe("severe-storm");
    expect(cyclone?.magnitude).toBe(70);
    expect(cyclone?.magnitudeKind).toBe("wind");
  });

  it("keeps only trusted source links", () => {
    const wildfire = normaliseEonet(eonet).find(
      (incident) => incident.id === "eonet:EONET_27091",
    );
    expect(wildfire?.sources.some((source) => source.label === "CalOES")).toBe(true);
    // Every surviving link is https on a trusted host.
    for (const incident of normaliseEonet(eonet)) {
      for (const source of incident.sources) {
        expect(source.url.startsWith("https://")).toBe(true);
      }
    }
  });
});

describe("classifyRegion", () => {
  it("recognises named places first", () => {
    expect(classifyRegion("73 km ENE of Dingxi, China", null)).toBe("asia");
    expect(classifyRegion("8 km NNW of Minto, Alaska", null)).toBe("americas");
    expect(classifyRegion("Wildfires in California", null)).toBe("americas");
    expect(classifyRegion("near Italy", null)).toBe("europe");
    expect(classifyRegion("off the coast of South Africa", null)).toBe("africa");
    expect(classifyRegion("near New Zealand", null)).toBe("oceania");
  });

  it("falls back to a coarse coordinate box, then unknown", () => {
    expect(classifyRegion("", { lat: 35.8, lon: 105.4 })).toBe("asia");
    expect(classifyRegion("", { lat: -8.7, lon: -167.2 })).toBe("oceania");
    expect(classifyRegion("", { lat: 38.6, lon: -122.4 })).toBe("americas");
    expect(classifyRegion("", { lat: 0, lon: 0 })).toBe("africa");
    expect(classifyRegion(null, null)).toBe("unknown");
  });
});

describe("dedupe", () => {
  it("merges the same earthquake reported by USGS and EONET", () => {
    const merged = dedupe([...normaliseUsgs(usgs), ...normaliseEonet(eonet)]);
    // 2 USGS + 4 EONET open − 1 shared China quake = 5.
    expect(merged).toHaveLength(5);
    const china = merged.filter((incident) => incident.region === "asia");
    expect(china).toHaveLength(1);
    // Sources from both providers survive, de-duplicated by URL.
    const urls = china[0].sources.map((source) => source.url);
    expect(urls.some((url) => url.includes("earthquake.usgs.gov"))).toBe(true);
    expect(urls.some((url) => url.includes("eonet.gsfc.nasa.gov"))).toBe(true);
    expect(new Set(urls).size).toBe(urls.length);
  });
});

describe("buildTopIssues", () => {
  const incidents = dedupe([...normaliseUsgs(usgs), ...normaliseEonet(eonet)]);
  const issues = buildTopIssues(incidents);

  it("produces at most six issues, each with supporting sources and a reason", () => {
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.length).toBeLessThanOrEqual(MAX_TOP_ISSUES);
    for (const issue of issues) {
      expect(issue.reason).not.toBe("");
      expect(issue.incidentIds.length).toBeGreaterThan(0);
      expect(issue.latestAt).not.toBe("");
    }
  });

  it("orders by significance, with earthquakes leading", () => {
    // Earthquakes carry the highest base score, so one must top the list.
    expect(issues[0].category).toBe("earthquake");
    for (let i = 1; i < issues.length; i++) {
      expect(issues[i - 1].score).toBeGreaterThanOrEqual(issues[i].score);
    }
  });

  it("gives each issue a plain-English reason", () => {
    const quake = issues.find((issue) => issue.category === "earthquake");
    expect(quake).toBeTruthy();
    expect(reasonFor(incidents.find((incident) => incident.category === "earthquake")!)).toMatch(
      /^Magnitude \d/,
    );
  });
});

describe("small helpers", () => {
  it("clips and collapses whitespace", () => {
    expect(clip("  hello   world  ", 100)).toBe("hello world");
    expect(clip("x".repeat(200), 10)).toHaveLength(10);
    expect(clip("x".repeat(200), 10).endsWith("…")).toBe(true);
  });

  it("extracts a place from a USGS description", () => {
    expect(placeFromUsgs("73 km ENE of Dingxi, China")).toBe("Dingxi, China");
    expect(placeFromUsgs("Dingxi, China")).toBe("Dingxi, China");
    expect(placeFromUsgs(null)).toBe("");
  });
});
