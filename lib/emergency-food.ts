/*
 * Hearth — 7-day food planner.
 *
 * Pure helpers for the rotating weekly food plan: estimating portions, calories
 * and protein from a small UK no-cook / ready-to-eat table, and building a
 * buying list of distinct dishes. Estimates are rough planning figures, not
 * dietary advice.
 */

import {
  MEAL_SLOT_KEYS,
  type FoodPlannerState,
  type MealSlotKey,
} from "@/lib/emergency-plan";

export const PLANNER_DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export type FoodEstimate = {
  kcalPerPortion: number;
  proteinGPerPortion: number;
  noCook: boolean;
};

/**
 * Rough per-portion estimates for common UK store-cupboard, no-cook or
 * low-power meals. Matching is case-insensitive and tolerant of partial names,
 * so "porridge oats" matches "porridge". Dishes not in this table are flagged
 * as unknown so the user can fill in their own figure.
 */
const FOOD_TABLE: { match: string; estimate: FoodEstimate }[] = [
  { match: "porridge", estimate: { kcalPerPortion: 150, proteinGPerPortion: 5, noCook: false } },
  { match: "cereal", estimate: { kcalPerPortion: 180, proteinGPerPortion: 6, noCook: true } },
  { match: "muesli", estimate: { kcalPerPortion: 200, proteinGPerPortion: 7, noCook: true } },
  { match: "baked beans", estimate: { kcalPerPortion: 200, proteinGPerPortion: 11, noCook: false } },
  { match: "soup", estimate: { kcalPerPortion: 180, proteinGPerPortion: 8, noCook: false } },
  { match: "tinned tuna", estimate: { kcalPerPortion: 190, proteinGPerPortion: 25, noCook: true } },
  { match: "tuna", estimate: { kcalPerPortion: 190, proteinGPerPortion: 25, noCook: true } },
  { match: "sardines", estimate: { kcalPerPortion: 200, proteinGPerPortion: 23, noCook: true } },
  { match: "mackerel", estimate: { kcalPerPortion: 220, proteinGPerPortion: 20, noCook: true } },
  { match: "peanut butter", estimate: { kcalPerPortion: 190, proteinGPerPortion: 8, noCook: true } },
  { match: "nuts", estimate: { kcalPerPortion: 180, proteinGPerPortion: 6, noCook: true } },
  { match: "crisps", estimate: { kcalPerPortion: 160, proteinGPerPortion: 2, noCook: true } },
  { match: "biscuit", estimate: { kcalPerPortion: 150, proteinGPerPortion: 2, noCook: true } },
  { match: "bread", estimate: { kcalPerPortion: 160, proteinGPerPortion: 6, noCook: true } },
  { match: "cracker", estimate: { kcalPerPortion: 150, proteinGPerPortion: 4, noCook: true } },
  { match: "rice cakes", estimate: { kcalPerPortion: 120, proteinGPerPortion: 3, noCook: true } },
  { match: "fruit", estimate: { kcalPerPortion: 80, proteinGPerPortion: 1, noCook: true } },
  { match: "dried fruit", estimate: { kcalPerPortion: 130, proteinGPerPortion: 1, noCook: true } },
  { match: "yoghurt", estimate: { kcalPerPortion: 150, proteinGPerPortion: 8, noCook: true } },
  { match: "cheese", estimate: { kcalPerPortion: 180, proteinGPerPortion: 10, noCook: true } },
  { match: "pasta", estimate: { kcalPerPortion: 250, proteinGPerPortion: 9, noCook: false } },
  { match: "rice", estimate: { kcalPerPortion: 240, proteinGPerPortion: 5, noCook: false } },
  { match: "noodles", estimate: { kcalPerPortion: 260, proteinGPerPortion: 7, noCook: false } },
  { match: "couscous", estimate: { kcalPerPortion: 230, proteinGPerPortion: 7, noCook: false } },
  { match: "instant noodles", estimate: { kcalPerPortion: 380, proteinGPerPortion: 8, noCook: false } },
  { match: "energy bar", estimate: { kcalPerPortion: 220, proteinGPerPortion: 6, noCook: true } },
  { match: "chocolate", estimate: { kcalPerPortion: 230, proteinGPerPortion: 3, noCook: true } },
];

/** Estimate for a dish name, or null when unknown. */
export function estimateFor(dishName: string): FoodEstimate | null {
  const name = dishName.trim().toLowerCase();
  if (!name) return null;
  // Longest match wins so "instant noodles" beats "noodles".
  let best: { estimate: FoodEstimate; length: number } | null = null;
  for (const entry of FOOD_TABLE) {
    if (name.includes(entry.match) && (!best || entry.match.length > best.length)) {
      best = { estimate: entry.estimate, length: entry.match.length };
    }
  }
  return best ? best.estimate : null;
}

export type PlannerTotals = {
  portions: number;
  kcal: number;
  proteinG: number;
  plannedMeals: number;
  unknownKcalMeals: number;
};

/** Totals across the whole week. Unknown dishes count portions but 0 kcal/protein. */
export function plannerTotals(planner: FoodPlannerState): PlannerTotals {
  let portions = 0;
  let kcal = 0;
  let proteinG = 0;
  let plannedMeals = 0;
  let unknownKcalMeals = 0;

  for (const day of planner.days) {
    for (const key of MEAL_SLOT_KEYS) {
      const slot = day[key];
      if (!slot.name) continue;
      plannedMeals += 1;
      portions += slot.portions;
      if (slot.kcal > 0) {
        kcal += slot.kcal * slot.portions;
        proteinG += slot.proteinG * slot.portions;
      } else {
        unknownKcalMeals += 1;
      }
    }
  }
  return { portions, kcal, proteinG, plannedMeals, unknownKcalMeals };
}

export type BuyingListItem = {
  dish: string;
  portions: number;
};

/** A buying list of distinct dishes and how many portions to buy across the week. */
export function foodBuyingList(planner: FoodPlannerState): BuyingListItem[] {
  const map = new Map<string, number>();
  for (const day of planner.days) {
    for (const key of MEAL_SLOT_KEYS) {
      const slot = day[key];
      if (!slot.name) continue;
      const name = slot.name.trim();
      map.set(name, (map.get(name) ?? 0) + slot.portions);
    }
  }
  return Array.from(map.entries())
    .map(([dish, portions]) => ({ dish, portions }))
    .sort((a, b) => a.dish.localeCompare(b.dish));
}

/** Suggested portions for a meal slot, defaulting to the household size. */
export function suggestedPortions(householdSize: number): number {
  return Math.max(1, Math.round(householdSize));
}

export const MEAL_SLOT_LABELS: Record<MealSlotKey, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
};
