import { describe, expect, it } from "vitest";
import {
  batteryCalculations,
  elapsedHours,
  formatHours,
  LIMITING_ACTIONS,
  mahToWh,
  outageFoodTargetPortions,
  outageWaterTargetLitres,
  simulateOutage,
} from "@/lib/emergency-outage";

describe("battery calculator", () => {
  it("converts mAh to watt-hours at the nominal cell voltage", () => {
    expect(mahToWh(1000)).toBeCloseTo(3.7, 5);
    expect(mahToWh(4000)).toBeCloseTo(14.8, 5);
  });

  it("reports null for unknown phone or bank", () => {
    const result = batteryCalculations({
      phoneMah: 0,
      bankMah: 0,
      bankEfficiencyPercent: 85,
      phoneDailyUsagePercent: 100,
    });
    expect(result.phoneWh).toBeNull();
    expect(result.bankUsableWh).toBeNull();
    expect(result.fullCharges).toBeNull();
    expect(result.phoneAliveHours).toBeNull();
  });

  it("computes full charges accounting for efficiency", () => {
    // 20000 mAh bank at 85% efficiency → 62.9 Wh usable; 4000 mAh phone → 14.8 Wh.
    const result = batteryCalculations({
      phoneMah: 4000,
      bankMah: 20000,
      bankEfficiencyPercent: 85,
      phoneDailyUsagePercent: 100,
    });
    expect(result.phoneWh).toBeCloseTo(14.8, 1);
    expect(result.bankUsableWh).toBeCloseTo(62.9, 1);
    expect(result.fullCharges).toBeCloseTo(4.25, 2);
    // one full charge lasts 1 day at 100%/day → 1 + 4.25 = 5.25 days.
    expect(result.phoneAliveDays).toBeCloseTo(5.25, 2);
    expect(result.phoneAliveHours).toBeCloseTo(126, 1);
  });

  it("halving daily usage doubles the phone's endurance", () => {
    const result = batteryCalculations({
      phoneMah: 4000,
      bankMah: 20000,
      bankEfficiencyPercent: 85,
      phoneDailyUsagePercent: 50,
    });
    // 2 days per charge × (1 + 4.25) = 10.5 days.
    expect(result.phoneAliveDays).toBeCloseTo(10.5, 2);
  });

  it("clamps nonsense efficiency and usage to safe defaults", () => {
    const result = batteryCalculations({
      phoneMah: 4000,
      bankMah: 20000,
      bankEfficiencyPercent: 999, // capped to 100%
      phoneDailyUsagePercent: 0, // falls back to 100%
    });
    expect(result.bankUsableWh).toBeCloseTo(mahToWh(20000), 1);
    expect(result.phoneAliveHours).toBeGreaterThan(0);
  });
});

describe("outage targets", () => {
  it("scales water and food by people and hours", () => {
    expect(outageWaterTargetLitres(2, 24)).toBe(6); // 2 × 3 L/day
    expect(outageWaterTargetLitres(4, 12)).toBe(6); // 4 × 3 × 0.5
    expect(outageFoodTargetPortions(2, 24)).toBe(6);
    expect(outageFoodTargetPortions(1, 48)).toBe(6);
  });
});

describe("simulateOutage", () => {
  const battery = {
    phoneMah: 4000,
    bankMah: 20000,
    bankEfficiencyPercent: 85,
    phoneDailyUsagePercent: 100,
  };

  it("distinguishes unknown from known-zero stock", () => {
    const result = simulateOutage({
      householdSize: 2,
      durationHours: 24,
      failing: ["power", "water"],
      drinkingWaterLitres: 0, // known zero
      foodPortions: 0,
      battery,
    });
    const power = result.resources.find((r) => r.id === "power")!;
    const water = result.resources.find((r) => r.id === "water")!;
    expect(power.unknown).toBe(false); // bank is set → known
    expect(water.unknown).toBe(false);
    expect(water.stored).toBe(0);
  });

  it("flags a resource with no stored amount as unknown", () => {
    const result = simulateOutage({
      householdSize: 2,
      durationHours: 24,
      failing: ["power"],
      drinkingWaterLitres: 0,
      foodPortions: 0,
      battery: { phoneMah: 0, bankMah: 0, bankEfficiencyPercent: 85, phoneDailyUsagePercent: 100 },
    });
    const power = result.resources.find((r) => r.id === "power")!;
    expect(power.unknown).toBe(true);
    expect(power.stored).toBeNull();
    expect(result.unknown).toContain("power");
  });

  it("finds the first limiting resource and reports shortfall", () => {
    // 2 people, 24h: water needs 6 L, supply needs 6 portions.
    // 3 L water → 12h coverage (limiting); 10 portions → enough (48h).
    const result = simulateOutage({
      householdSize: 2,
      durationHours: 24,
      failing: ["water", "supply"],
      drinkingWaterLitres: 3,
      foodPortions: 10,
      battery,
    });
    const water = result.resources.find((r) => r.id === "water")!;
    const supply = result.resources.find((r) => r.id === "supply")!;
    expect(water.shortfall).toBe(3);
    expect(water.hoursCovered).toBeCloseTo(12, 1);
    expect(supply.shortfall).toBe(0);
    expect(result.limiting).toBe("water");
  });

  it("reports no limiting resource when everything is covered", () => {
    const result = simulateOutage({
      householdSize: 2,
      durationHours: 12,
      failing: ["water", "supply"],
      drinkingWaterLitres: 6,
      foodPortions: 6,
      battery,
    });
    expect(result.limiting).toBeNull();
  });

  it("only considers failing resources for the limiting one", () => {
    const result = simulateOutage({
      householdSize: 2,
      durationHours: 24,
      failing: ["supply"],
      drinkingWaterLitres: 0, // water fails nothing here
      foodPortions: 3, // 12h → limiting
      battery,
    });
    expect(result.limiting).toBe("supply");
  });

  it("clamps duration to 6..168 hours", () => {
    const short = simulateOutage({
      householdSize: 2,
      durationHours: 1,
      failing: [],
      drinkingWaterLitres: 0,
      foodPortions: 0,
      battery,
    });
    expect(short.durationHours).toBe(6);
    const long = simulateOutage({
      householdSize: 2,
      durationHours: 999,
      failing: [],
      drinkingWaterLitres: 0,
      foodPortions: 0,
      battery,
    });
    expect(long.durationHours).toBe(168);
  });

  it("provides next actions for every resource", () => {
    for (const id of ["power", "water", "comms", "supply"] as const) {
      expect(LIMITING_ACTIONS[id].length).toBeGreaterThan(0);
    }
  });
});

describe("formatHours", () => {
  it("renders hours and whole days", () => {
    expect(formatHours(12)).toBe("12 hours");
    expect(formatHours(1)).toBe("1 hour");
    expect(formatHours(24)).toBe("1 day");
    expect(formatHours(72)).toBe("3 days");
    expect(formatHours(null)).toBe("unknown");
    expect(formatHours(2.5)).toBe("2.5 hours");
  });
});

describe("elapsedHours", () => {
  it("computes hours since the start, or null when unstarted/invalid", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    expect(elapsedHours("2026-12-17T06:00:00Z", now)).toBeCloseTo(6, 5);
    expect(elapsedHours("", now)).toBeNull();
    expect(elapsedHours("not-a-date", now)).toBeNull();
  });
});
