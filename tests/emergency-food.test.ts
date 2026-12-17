import { describe, expect, it } from "vitest";
import {
  emptyFoodPlanner,
  emptyMealSlot,
  type FoodDay,
  type MealSlot,
} from "@/lib/emergency-plan";
import {
  estimateFor,
  foodBuyingList,
  plannerTotals,
  suggestedPortions,
} from "@/lib/emergency-food";

function slot(name: string, portions = 2, kcal = 0, proteinG = 0): MealSlot {
  return { ...emptyMealSlot(), name, portions, kcal, proteinG };
}

function day(overrides: Partial<FoodDay>): FoodDay {
  return { ...emptyFoodPlanner().days[0], ...overrides };
}

describe("estimateFor", () => {
  it("matches known dishes case-insensitively and tolerates partial names", () => {
    expect(estimateFor("porridge oats")?.kcalPerPortion).toBe(150);
    expect(estimateFor("Porridge")?.proteinGPerPortion).toBe(5);
    expect(estimateFor("baked beans on toast")?.noCook).toBe(false);
  });

  it("prefers the longest match", () => {
    expect(estimateFor("instant noodles")?.kcalPerPortion).toBe(380);
    expect(estimateFor("noodles")?.kcalPerPortion).toBe(260);
  });

  it("returns null for unknown or empty dishes", () => {
    expect(estimateFor("")).toBeNull();
    expect(estimateFor("mystery stew")).toBeNull();
  });
});

describe("plannerTotals", () => {
  it("sums portions and estimates, flagging unknown-kcal meals", () => {
    const planner = emptyFoodPlanner();
    planner.days[0] = day({ breakfast: slot("porridge", 2, 150, 5) });
    planner.days[1] = day({
      lunch: slot("mystery stew", 2, 0, 0),
      dinner: slot("baked beans", 2, 200, 11),
    });
    const totals = plannerTotals(planner);
    expect(totals.plannedMeals).toBe(3);
    expect(totals.portions).toBe(6);
    expect(totals.kcal).toBe(150 * 2 + 200 * 2); // mystery stew counts 0
    expect(totals.proteinG).toBe(5 * 2 + 11 * 2);
    expect(totals.unknownKcalMeals).toBe(1);
  });
});

describe("foodBuyingList", () => {
  it("aggregates portions by dish across the week", () => {
    const planner = emptyFoodPlanner();
    planner.days[0] = day({ breakfast: slot("porridge", 2), lunch: slot("porridge", 3) });
    planner.days[1] = day({ dinner: slot("beans", 2) });
    const list = foodBuyingList(planner);
    expect(list).toEqual([
      { dish: "beans", portions: 2 },
      { dish: "porridge", portions: 5 },
    ]);
  });

  it("ignores unplanned slots", () => {
    const planner = emptyFoodPlanner();
    expect(foodBuyingList(planner)).toEqual([]);
  });
});

describe("suggestedPortions", () => {
  it("defaults to household size, at least one", () => {
    expect(suggestedPortions(4)).toBe(4);
    expect(suggestedPortions(0)).toBe(1);
  });
});
