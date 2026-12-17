import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOCATION_ID,
  UK_LOCATIONS,
  locationById,
} from "@/lib/emergency-alerts/locations";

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
      expect(loc.metOfficeRegion).toMatch(/^(UK|os|he|gr|st|ta|dg|ni|wl|nw|ne|yh|wm|em|ee|sw|se)$/);
    }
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
