// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/lib/emergency-plan";
import {
  canUseLocalStorage,
  loadPlan,
  savePlan,
} from "@/lib/emergency-plan-store";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("emergency plan storage (state isolation)", () => {
  it("round-trips a plan for the same household and user", () => {
    const plan = { ...emptyPlan(), householdSize: 4, drinkingWaterLitres: 36 };
    expect(savePlan("h1", "u1", plan)).toBe(true);

    const loaded = loadPlan("h1", "u1");
    expect(loaded.storageOk).toBe(true);
    expect(loaded.plan.householdSize).toBe(4);
    expect(loaded.plan.drinkingWaterLitres).toBe(36);
  });

  it("keeps households and users isolated", () => {
    const plan = { ...emptyPlan(), foodPortions: 9 };
    savePlan("h1", "u1", plan);

    expect(loadPlan("h2", "u1").plan.foodPortions).toBe(0);
    expect(loadPlan("h1", "u2").plan.foodPortions).toBe(0);
    expect(loadPlan("h1", "u1").plan.foodPortions).toBe(9);
  });

  it("returns a fresh plan for a missing key without failing", () => {
    const loaded = loadPlan("h1", "u1");
    expect(loaded.storageOk).toBe(true);
    expect(loaded.plan.householdSize).toBe(emptyPlan().householdSize);
  });

  it("treats a corrupt value as no plan, not an error", () => {
    window.localStorage.setItem(
      "hearth.emergency-plan.v1.h1.u1",
      "{not-json",
    );
    const loaded = loadPlan("h1", "u1");
    expect(loaded.storageOk).toBe(true);
    expect(loaded.plan.foodPortions).toBe(0);
  });

  it("falls back gracefully when storage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });

    expect(canUseLocalStorage()).toBe(false);
    expect(savePlan("h1", "u1", emptyPlan())).toBe(false);
  });

  it("falls back when reads throw", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });

    expect(loadPlan("h1", "u1").storageOk).toBe(false);
  });
});
