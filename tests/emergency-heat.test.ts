import { describe, expect, it } from "vitest";
import {
  ENERGY_EMERGENCY_CONTACTS,
  POWER_CUT_GUIDANCE_URL,
  energyEmergencyText,
  telDigits,
} from "@/lib/emergency-heat";

describe("energy emergency contacts", () => {
  it("carries the four verified GB vs NI numbers", () => {
    const byId = Object.fromEntries(
      ENERGY_EMERGENCY_CONTACTS.map((c) => [c.id, c.phone]),
    );
    expect(byId).toEqual({
      "power-gb": "105",
      "power-ni": "03457 643643",
      "gas-gb": "0800 111 999",
      "gas-ni": "0800 002 001",
    });
  });

  it("lists Northern Ireland separately from Great Britain", () => {
    for (const kind of ["electricity", "gas"] as const) {
      const nations = ENERGY_EMERGENCY_CONTACTS.filter(
        (c) => c.kind === kind,
      ).map((c) => c.nation);
      expect(nations).toEqual(["GB", "NI"]);
    }
  });

  it("links every number to its verified official source", () => {
    const sources: Record<string, string> = {
      "power-gb": "https://beready.campaign.gov.uk/be-informed-about-hazards/power-cuts/",
      "power-ni": "https://beready.campaign.gov.uk/be-informed-about-hazards/power-cuts/",
      "gas-gb": "https://www.sgn.co.uk/Contact-SGN",
      "gas-ni": "https://www.nidirect.gov.uk/articles/energy-power-supply-and-utilities",
    };
    for (const contact of ENERGY_EMERGENCY_CONTACTS) {
      expect(contact.source).toBe(sources[contact.id]);
      expect(contact.source).toMatch(/^https:\/\/[^\s]+$/);
    }
  });

  it("exposes the general power-cut guidance URL", () => {
    expect(POWER_CUT_GUIDANCE_URL).toBe(
      "https://www.maldon.gov.uk/info/20093/flooding_and_drainage/9406/power_cuts",
    );
  });
});

describe("telDigits", () => {
  it("strips spaces and formatting for dial links", () => {
    expect(telDigits("105")).toBe("105");
    expect(telDigits("03457 643643")).toBe("03457643643");
    expect(telDigits("0800 111 999")).toBe("0800111999");
    expect(telDigits("0800 002 001")).toBe("0800002001");
  });

  it("yields a non-empty digits-only value for every contact", () => {
    for (const contact of ENERGY_EMERGENCY_CONTACTS) {
      const digits = telDigits(contact.phone);
      expect(digits).toMatch(/^\d+$/);
      expect(digits.length).toBeGreaterThan(0);
    }
  });
});

describe("energyEmergencyText", () => {
  it("renders a printable listing with numbers and source URLs", () => {
    const text = energyEmergencyText();
    expect(text).toContain("105");
    expect(text).toContain("03457 643643");
    expect(text).toContain("0800 111 999");
    expect(text).toContain("0800 002 001");
    expect(text).toContain("beready.campaign.gov.uk");
    expect(text).toContain("sgn.co.uk");
    expect(text).toContain("nidirect.gov.uk");
  });
});
