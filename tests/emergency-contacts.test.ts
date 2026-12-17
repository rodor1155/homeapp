import { describe, expect, it } from "vitest";
import {
  ALL_WATER_PROVIDERS,
  ENGLAND_WALES_WATER_PROVIDERS,
  NI_WATER_PROVIDER,
  OFWAT_CONTACT_URL,
  SCOTLAND_WATER_PROVIDER,
  WATER_SUPPLIER_FINDER_URL,
  waterDirectoryText,
  WATER_PROVIDERS_BY_NATION,
} from "@/lib/emergency-contacts";

describe("UK water providers directory", () => {
  it("lists Northern Ireland separately from England, Wales and Scotland", () => {
    const nations = WATER_PROVIDERS_BY_NATION.map((n) => n.id);
    expect(nations).toEqual(["englandWales", "scotland", "northernIreland"]);

    const niNation = WATER_PROVIDERS_BY_NATION.find((n) => n.id === "northernIreland")!;
    expect(niNation.providers).toHaveLength(1);
    expect(niNation.providers[0].name).toBe("Northern Ireland Water");

    const scotland = WATER_PROVIDERS_BY_NATION.find((n) => n.id === "scotland")!;
    expect(scotland.providers).toHaveLength(1);
    expect(scotland.providers[0].name).toBe("Scottish Water");
  });

  it("covers the major England & Wales companies including SES Water", () => {
    const names = ENGLAND_WALES_WATER_PROVIDERS.map((p) => p.name);
    expect(names).toContain("Thames Water");
    expect(names).toContain("Severn Trent Water");
    expect(names).toContain("Welsh Water (Dŵr Cymru)");
    expect(names).toContain("SES Water");
  });

  it("carries only the verified helplines", () => {
    const verified: Record<string, string> = {
      "thames": "0800 316 9800",
      "severn-trent": "0800 783 4444",
      "ses-water": "01737 772 000",
      "scottish-water": "0800 077 8778",
      "ni-water": "03457 440088",
    };

    for (const provider of ALL_WATER_PROVIDERS) {
      const expected = verified[provider.id];
      if (expected) {
        expect(provider.phone).toBe(expected);
        expect(provider.phoneLabel).toBeTruthy();
      } else {
        // No unverified phone numbers: everything else links out instead.
        expect(provider.phone).toBeNull();
      }
    }

    expect(NI_WATER_PROVIDER.phone).toBe("03457 440088");
    expect(SCOTLAND_WATER_PROVIDER.phone).toBe("0800 077 8778");
  });

  it("gives every provider a functional official https site", () => {
    for (const provider of ALL_WATER_PROVIDERS) {
      expect(provider.website).toMatch(/^https:\/\/[^\s]+$/);
    }
  });

  it("has unique ids", () => {
    const ids = ALL_WATER_PROVIDERS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("exposes the official supplier finder and Ofwat contact pages", () => {
    expect(WATER_SUPPLIER_FINDER_URL).toBe(
      "https://water.org.uk/customers/find-your-supplier",
    );
    expect(OFWAT_CONTACT_URL).toBe(
      "https://www.ofwat.gov.uk/households/your-water-company/contact-companies/",
    );
  });

  it("renders a printable directory grouped by nation, with source URLs", () => {
    const text = waterDirectoryText();
    expect(text).toContain("England & Wales");
    expect(text).toContain("Northern Ireland");
    expect(text).toContain(NI_WATER_PROVIDER.phone);
    expect(text).toContain("Scottish Water");
    expect(text).toContain("SES Water");
    expect(text).toContain("01737 772 000");
    // Source URLs are printed, not just bare domain names.
    expect(text).toContain("https://www.thameswater.co.uk");
    expect(text).toContain(WATER_SUPPLIER_FINDER_URL);
    expect(text).toContain(OFWAT_CONTACT_URL);
  });
});
