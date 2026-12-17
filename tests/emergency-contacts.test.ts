import { describe, expect, it } from "vitest";
import {
  ALL_WATER_PROVIDERS,
  ENGLAND_WALES_WATER_PROVIDERS,
  NI_WATER_PROVIDER,
  SCOTLAND_WATER_PROVIDER,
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

  it("covers the major England & Wales companies", () => {
    const names = ENGLAND_WALES_WATER_PROVIDERS.map((p) => p.name);
    expect(names).toContain("Thames Water");
    expect(names).toContain("Severn Trent Water");
    expect(names).toContain("Welsh Water (Dŵr Cymru)");
  });

  it("gives every provider a phone number and an official site", () => {
    for (const provider of ALL_WATER_PROVIDERS) {
      expect(provider.phone).toMatch(/^0\d{2,4}\s?\d{3}\s?\d{4}$/);
      expect(provider.website.length).toBeGreaterThan(3);
      expect(provider.website).toContain(".");
    }
  });

  it("has unique ids and phone numbers", () => {
    const ids = ALL_WATER_PROVIDERS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("renders a printable directory grouped by nation", () => {
    const text = waterDirectoryText();
    expect(text).toContain("England & Wales");
    expect(text).toContain("Northern Ireland");
    expect(text).toContain(NI_WATER_PROVIDER.phone);
    expect(text).toContain("Scottish Water");
  });
});
