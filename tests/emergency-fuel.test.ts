import { describe, expect, it } from "vitest";
import { emptyFuel, type FuelAppliance } from "@/lib/emergency-plan";
import {
  applianceRunHours,
  applianceWhPerDay,
  fuelBreakdown,
  fuelTotalWhPerDay,
  NO_COOK_IDEAS,
  FUEL_SAFETY_NOTES,
} from "@/lib/emergency-fuel";

function appliance(overrides: Partial<FuelAppliance> = {}): FuelAppliance {
  return {
    id: "a1",
    name: "Phone charger",
    watts: 10,
    minutesPerUse: 120,
    usesPerDay: 1,
    ...overrides,
  };
}

describe("applianceWhPerDay", () => {
  it("converts watts and minutes into watt-hours per day", () => {
    // 10 W × 120 min = 20 Wh
    expect(applianceWhPerDay(appliance())).toBe(20);
    // 100 W × 30 min × 2 uses = 100 Wh
    expect(applianceWhPerDay(appliance({ watts: 100, minutesPerUse: 30, usesPerDay: 2 }))).toBe(100);
  });

  it("returns null for unknown wattage", () => {
    expect(applianceWhPerDay(appliance({ watts: null }))).toBeNull();
  });
});

describe("applianceRunHours", () => {
  it("divides stored energy by daily draw", () => {
    // 200 Wh stored / 20 Wh per day = 10 hours? No — days, see below.
    expect(applianceRunHours(appliance(), 200)).toBe(10);
  });

  it("returns null when either side is unknown", () => {
    expect(applianceRunHours(appliance({ watts: null }), 200)).toBeNull();
    expect(applianceRunHours(appliance(), null)).toBeNull();
    expect(applianceRunHours(appliance({ watts: 0, minutesPerUse: 0 }), 200)).toBeNull();
  });
});

describe("fuelBreakdown and fuelTotalWhPerDay", () => {
  it("sums known appliances and ignores unknown wattage", () => {
    const fuel = {
      ...emptyFuel(),
      appliances: [
        appliance({ id: "a", watts: 10, minutesPerUse: 120 }), // 20 Wh
        appliance({ id: "b", watts: null }), // unknown
        appliance({ id: "c", watts: 100, minutesPerUse: 30 }), // 50 Wh
      ],
    };
    expect(fuelTotalWhPerDay(fuel)).toBe(70);
    const breakdown = fuelBreakdown(fuel);
    expect(breakdown.find((b) => b.id === "a")?.whPerDay).toBe(20);
    expect(breakdown.find((b) => b.id === "b")?.whPerDay).toBeNull();
  });

  it("returns null total when nothing is known", () => {
    const fuel = { ...emptyFuel(), appliances: [appliance({ watts: null })] };
    expect(fuelTotalWhPerDay(fuel)).toBeNull();
  });
});

describe("safety and no-cook content", () => {
  it("warns against indoor stoves, barbecues and generators", () => {
    const joined = FUEL_SAFETY_NOTES.join(" ");
    expect(joined).toMatch(/generator/i);
    expect(joined).toMatch(/barbecue/i);
    expect(joined).toMatch(/carbon monoxide/i);
  });

  it("offers no-cook alternatives", () => {
    expect(NO_COOK_IDEAS.length).toBeGreaterThan(3);
  });
});
