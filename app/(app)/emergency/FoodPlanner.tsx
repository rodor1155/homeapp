"use client";

import { Sparkles } from "lucide-react";
import { Card } from "@/components/ui";
import {
  MEAL_SLOT_KEYS,
  type EmergencyPlan,
  type MealSlotKey,
} from "@/lib/emergency-plan";
import {
  MEAL_SLOT_LABELS,
  PLANNER_DAYS,
  estimateFor,
  foodBuyingList,
  plannerTotals,
  suggestedPortions,
} from "@/lib/emergency-food";

function parseCount(value: string): number {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(parsed, 100_000);
}

export default function FoodPlanner({
  plan,
  update,
}: {
  plan: EmergencyPlan;
  update: (mutator: (prev: EmergencyPlan) => EmergencyPlan) => void;
}) {
  const totals = plannerTotals(plan.foodPlanner);
  const buyingList = foodBuyingList(plan.foodPlanner);

  function updateSlot(
    dayIndex: number,
    key: MealSlotKey,
    patch: Partial<EmergencyPlan["foodPlanner"]["days"][number][MealSlotKey]>,
  ) {
    update((prev) => {
      const days = prev.foodPlanner.days.map((day, index) =>
        index === dayIndex
          ? { ...day, [key]: { ...day[key], ...patch } }
          : day,
      );
      return { ...prev, foodPlanner: { days } };
    });
  }

  function applyEstimate(dayIndex: number, key: MealSlotKey) {
    update((prev) => {
      const slot = prev.foodPlanner.days[dayIndex][key];
      const estimate = estimateFor(slot.name);
      if (!estimate) return prev;
      const days = prev.foodPlanner.days.map((day, index) =>
        index === dayIndex
          ? {
              ...day,
              [key]: {
                ...slot,
                portions: slot.portions || suggestedPortions(prev.householdSize),
                kcal: estimate.kcalPerPortion,
                proteinG: estimate.proteinGPerPortion,
              },
            }
          : day,
      );
      return { ...prev, foodPlanner: { days } };
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Card title="7-day food plan">
        <p className="mb-3 text-sm text-ink-soft">
          Plan a week of meals that need little or no cooking. Estimates are rough
          planning figures, not dietary advice.
        </p>
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-sage-tint px-3 py-2 text-sm text-sage" role="status">
          <span className="tnum font-semibold">{totals.portions} portions</span>
          <span className="tnum font-semibold">{totals.kcal} kcal</span>
          <span className="tnum font-semibold">{totals.proteinG} g protein</span>
          {totals.unknownKcalMeals > 0 ? (
            <span className="text-ochre">{totals.unknownKcalMeals} meal(s) without an estimate</span>
          ) : null}
        </div>

        <div className="flex flex-col gap-3">
          {plan.foodPlanner.days.map((day, dayIndex) => (
            <div key={PLANNER_DAYS[dayIndex]} className="rounded-lg border border-rule p-3">
              <p className="mb-2 text-sm font-semibold text-ink">{PLANNER_DAYS[dayIndex]}</p>
              <div className="flex flex-col gap-2">
                {MEAL_SLOT_KEYS.map((key) => {
                  const slot = day[key];
                  return (
                    <div key={key} className="grid grid-cols-[1fr_auto] items-center gap-2">
                      <div className="grid grid-cols-[4.5rem_1fr] items-center gap-2">
                        <span className="text-xs text-ink-faint">{MEAL_SLOT_LABELS[key]}</span>
                        <input
                          className="field-input"
                          aria-label={`${PLANNER_DAYS[dayIndex]} ${MEAL_SLOT_LABELS[key]}`}
                          placeholder="Dish"
                          value={slot.name}
                          maxLength={120}
                          onChange={(e) =>
                            updateSlot(dayIndex, key, { name: e.target.value })
                          }
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          className="field-input tnum w-16"
                          aria-label={`${PLANNER_DAYS[dayIndex]} ${MEAL_SLOT_LABELS[key]} portions`}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          placeholder="Portions"
                          value={slot.portions || ""}
                          onChange={(e) =>
                            updateSlot(dayIndex, key, { portions: parseCount(e.target.value) })
                          }
                        />
                        <button
                          type="button"
                          className="btn-ghost h-9 w-9 shrink-0 p-0"
                          aria-label={`Estimate ${MEAL_SLOT_LABELS[key]} for ${PLANNER_DAYS[dayIndex]}`}
                          title="Estimate calories and protein"
                          onClick={() => applyEstimate(dayIndex, key)}
                        >
                          <Sparkles size={15} aria-hidden />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Buying list">
        {buyingList.length === 0 ? (
          <p className="text-sm text-ink-soft">
            Add dishes above and we&rsquo;ll total up what to buy for the week.
          </p>
        ) : (
          <ul className="flex flex-col">
            {buyingList.map((entry) => (
              <li key={entry.dish} className="flex items-baseline justify-between gap-3 py-1.5">
                <span className="min-w-0 flex-1 text-sm text-ink">{entry.dish}</span>
                <span className="tnum text-sm font-semibold text-ochre">
                  {entry.portions} {entry.portions === 1 ? "portion" : "portions"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="No-cook ideas">
        <p className="text-sm text-ink-soft">
          When the cooker is off, reach for things that are safe cold:
        </p>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm text-ink">
          <li>Cereal or porridge pots with long-life milk</li>
          <li>Tinned fish with crackers or bread</li>
          <li>Beans or soup eaten cold straight from the tin</li>
          <li>Peanut butter or cheese sandwiches</li>
          <li>Dried fruit, nuts and energy bars</li>
        </ul>
      </Card>
    </div>
  );
}
