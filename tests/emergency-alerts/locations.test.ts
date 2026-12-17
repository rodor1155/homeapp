import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOCATION_ID,
  UK_LOCATIONS,
  locationById,
  locationByIdStrict,
} from "@/lib/emergency-alerts/locations";

const ALL_REGION_CODES = [
  "os", "he", "gr", "st", "ta", "dg", "ni", "wl",
  "nw", "ne", "yh", "wm", "em", "ee", "sw", "se",
];

describe("UK_LOCATIONS", () => {
  it("keeps coordinates coarse (one decimal place) so no precise location is sent", () => {
    for (const loc of UK_LOCATIONS) {
      expect(Number.isInteger(loc.latitude * 10)).toBe(true);
      expect(Number.isInteger(loc.longitude * 10)).toBe(true);
    }
  });

  it("covers all four UK nations", () => {
    const nations = new Set(UK_LOCATIONS.map((loc) => loc.nation));
    expect(nations).toEqual(
      new Set(["England", "Scotland", "Wales", "Northern Ireland"]),
    );
  });

  it("every area maps to a known Met Office region code", () => {
    for (const loc of UK_LOCATIONS) {
      expect(loc.metOfficeRegion).toMatch(
        /^(UK|os|he|gr|st|ta|dg|ni|wl|nw|ne|yh|wm|em|ee|sw|se)$/,
      );
    }
  });

  it("covers every Met Office region code at least once", () => {
    const covered = new Set(UK_LOCATIONS.map((loc) => loc.metOfficeRegion));
    for (const code of ALL_REGION_CODES) {
      expect(covered.has(code)).toBe(true);
    }
  });

  it("includes Surrey at the required coarse coordinate", () => {
    const surrey = UK_LOCATIONS.find((loc) => loc.id === "surrey");
    expect(surrey).toBeDefined();
    expect(surrey?.latitude).toBe(51.3);
    expect(surrey?.longitude).toBe(-0.3);
    expect(surrey?.metOfficeRegion).toBe("se");
    expect(surrey?.label).toContain("Ashtead");
  });
});

describe("locationById", () => {
  it("resolves known ids case-insensitively", () => {
    expect(locationById("cardiff").id).toBe("cardiff");
    expect(locationById("CARDIFF").id).toBe("cardiff");
  });

  it("falls back to the default for unknown ids", () => {
    expect(locationById("nowhere").id).toBe(DEFAULT_LOCATION_ID);
    expect(locationById(null).id).toBe(DEFAULT_LOCATION_ID);
  });
});

describe("locationByIdStrict", () => {
  it("resolves known ids and returns null for unknown ones (no silent fallback)", () => {
    expect(locationByIdStrict("surrey")?.id).toBe("surrey");
    expect(locationByIdStrict("nowhere")).toBeNull();
    expect(locationByIdStrict(null)).toBeNull();
    expect(locationByIdStrict("")).toBeNull();
  });
});
