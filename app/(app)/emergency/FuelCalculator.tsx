"use client";

import { Plus, Trash2 } from "lucide-react";
import { Card, Field } from "@/components/ui";
import { makeId, type EmergencyPlan, type FuelAppliance } from "@/lib/emergency-plan";
import {
  FUEL_SAFETY_NOTES,
  NO_COOK_IDEAS,
  applianceRunHours,
  applianceWhPerDay,
  fuelTotalWhPerDay,
} from "@/lib/emergency-fuel";

function parseCount(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.min(parsed, 10_000_000);
}

export default function FuelCalculator({
  plan,
  update,
}: {
  plan: EmergencyPlan;
  update: (mutator: (prev: EmergencyPlan) => EmergencyPlan) => void;
}) {
  const fuel = plan.fuel;
  const total = fuelTotalWhPerDay(fuel);

  function addAppliance() {
    update((prev) => ({
      ...prev,
      fuel: {
        ...prev.fuel,
        appliances: [
          ...prev.fuel.appliances,
          { id: makeId("appliance"), name: "", watts: null, minutesPerUse: 0, usesPerDay: 1 },
        ],
      },
    }));
  }

  function updateAppliance(id: string, patch: Partial<FuelAppliance>) {
    update((prev) => ({
      ...prev,
      fuel: {
        ...prev.fuel,
        appliances: prev.fuel.appliances.map((appliance) =>
          appliance.id === id ? { ...appliance, ...patch } : appliance,
        ),
      },
    }));
  }

  function removeAppliance(id: string) {
    update((prev) => ({
      ...prev,
      fuel: {
        ...prev.fuel,
        appliances: prev.fuel.appliances.filter((appliance) => appliance.id !== id),
      },
    }));
  }

  return (
    <div className="flex flex-col gap-4">
      <Card title="Fuel & energy use">
        <p className="mb-3 text-sm text-ink-soft">
          Estimate how much energy your essentials draw, and how long a stored
          battery would run them.
        </p>

        {fuel.appliances.length === 0 ? (
          <p className="text-sm text-ink-faint">
            No appliances yet — add a phone charger, radio or reading light to start.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {fuel.appliances.map((appliance) => {
              const whPerDay = applianceWhPerDay(appliance);
              const runHours = applianceRunHours(appliance, fuel.storedEnergyWh);
              return (
                <div key={appliance.id} className="rounded-lg border border-rule p-3">
                  <div className="flex gap-2">
                    <input
                      className="field-input flex-1"
                      aria-label="Appliance name"
                      placeholder="Appliance"
                      value={appliance.name}
                      maxLength={120}
                      onChange={(e) => updateAppliance(appliance.id, { name: e.target.value })}
                    />
                    <button
                      type="button"
                      className="btn-ghost h-11 w-11 shrink-0 p-0"
                      aria-label={`Remove ${appliance.name || "appliance"}`}
                      onClick={() => removeAppliance(appliance.id)}
                    >
                      <Trash2 size={17} aria-hidden />
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <Field label="Watts">
                      <input
                        className="field-input tnum"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        placeholder="W"
                        value={appliance.watts ?? ""}
                        onChange={(e) =>
                          updateAppliance(appliance.id, { watts: parseCount(e.target.value) })
                        }
                      />
                    </Field>
                    <Field label="Minutes / use">
                      <input
                        className="field-input tnum"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={appliance.minutesPerUse}
                        onChange={(e) =>
                          updateAppliance(appliance.id, {
                            minutesPerUse: Math.max(0, parseCount(e.target.value) ?? 0),
                          })
                        }
                      />
                    </Field>
                    <Field label="Uses / day">
                      <input
                        className="field-input tnum"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={appliance.usesPerDay}
                        onChange={(e) =>
                          updateAppliance(appliance.id, {
                            usesPerDay: Math.max(0, parseCount(e.target.value) ?? 0),
                          })
                        }
                      />
                    </Field>
                  </div>
                  {whPerDay != null ? (
                    <p className="mt-2 text-xs text-ink-faint" role="status">
                      About {Math.round(whPerDay)} Wh per day
                      {runHours != null ? (
                        <> · runs {Math.round(runHours * 10) / 10} hours on your stored energy</>
                      ) : null}
                    </p>
                  ) : (
                    <p className="mt-2 text-xs text-ink-faint">
                      Add the wattage to see its energy use.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <button type="button" onClick={addAppliance} className="btn-quiet mt-3 w-full">
          <Plus size={16} aria-hidden />
          Add appliance
        </button>

        <div className="mt-4 border-t border-rule pt-4">
          <Field label="Stored energy" hint="watt-hours — from a battery or power bank">
            <input
              className="field-input tnum"
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="e.g. 200"
              value={fuel.storedEnergyWh ?? ""}
              onChange={(e) =>
                update((prev) => ({
                  ...prev,
                  fuel: { ...prev.fuel, storedEnergyWh: parseCount(e.target.value) },
                }))
              }
            />
          </Field>
          {total != null ? (
            <p className="mt-2 text-sm text-ink-soft" role="status">
              Your essentials draw about{" "}
              <strong className="tnum text-ink">{Math.round(total)} Wh per day</strong>.
            </p>
          ) : null}
        </div>
      </Card>

      <Card title="Stay safe">
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-ink">
          {FUEL_SAFETY_NOTES.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </Card>

      <Card title="No-cook alternatives">
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-ink">
          {NO_COOK_IDEAS.map((idea) => (
            <li key={idea}>{idea}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
