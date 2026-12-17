"use client";

import { Clock, Gauge, RotateCcw, Smartphone } from "lucide-react";
import { Card, Field } from "@/components/ui";
import {
  MAX_OUTAGE_HOURS,
  MIN_OUTAGE_HOURS,
  OUTAGE_RESOURCE_IDS,
  type EmergencyPlan,
  type OutageResourceId,
} from "@/lib/emergency-plan";
import {
  LIMITING_ACTIONS,
  RESOURCE_LABELS,
  batteryCalculations,
  elapsedHours,
  formatHours,
  simulateOutage,
} from "@/lib/emergency-outage";
import { powerCutStages } from "@/lib/emergency-plan-export";
import type { LocaleLabel } from "@/lib/emergency-plan-export";

function parseHours(value: string): number {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed)) return MIN_OUTAGE_HOURS;
  return Math.min(MAX_OUTAGE_HOURS, Math.max(MIN_OUTAGE_HOURS, parsed));
}

function toLocalInputValue(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

function fromLocalInputValue(value: string): string {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

export default function OutageSimulator({
  plan,
  locale,
  update,
}: {
  plan: EmergencyPlan;
  locale: LocaleLabel;
  update: (mutator: (prev: EmergencyPlan) => EmergencyPlan) => void;
}) {
  const outage = plan.outage;
  const result = simulateOutage({
    householdSize: plan.householdSize,
    durationHours: outage.durationHours,
    failing: outage.failing,
    drinkingWaterLitres: plan.drinkingWaterLitres,
    foodPortions: plan.foodPortions,
    battery: {
      phoneMah: outage.phoneMah,
      bankMah: outage.bankMah,
      bankEfficiencyPercent: outage.bankEfficiencyPercent,
      phoneDailyUsagePercent: outage.phoneDailyUsagePercent,
    },
  });
  const battery = batteryCalculations({
    phoneMah: outage.phoneMah,
    bankMah: outage.bankMah,
    bankEfficiencyPercent: outage.bankEfficiencyPercent,
    phoneDailyUsagePercent: outage.phoneDailyUsagePercent,
  });

  const phases = powerCutStages(locale);
  const elapsed = elapsedHours(outage.startedAt);

  function toggleFailing(id: OutageResourceId) {
    update((prev) => {
      const current = prev.outage.failing;
      const next = current.includes(id)
        ? current.filter((r) => r !== id)
        : [...current, id];
      return {
        ...prev,
        outage: { ...prev.outage, failing: next.length > 0 ? next : ["power"] },
      };
    });
  }

  function setBatteryField(
    key: "phoneMah" | "bankMah" | "bankEfficiencyPercent" | "phoneDailyUsagePercent",
    value: number,
  ) {
    update((prev) => ({
      ...prev,
      outage: { ...prev.outage, [key]: value },
    }));
  }

  function startOutage() {
    update((prev) => ({
      ...prev,
      outage: { ...prev.outage, startedAt: new Date().toISOString() },
    }));
  }

  function resetOutage() {
    update((prev) => ({
      ...prev,
      outage: {
        ...prev.outage,
        startedAt: "",
        completedPhases: [],
        // Stock (water, food, battery) is deliberately preserved.
      },
    }));
  }

  function togglePhase(key: "hour" | "day" | "threeDays") {
    update((prev) => {
      const phases = prev.outage.completedPhases;
      const next = phases.includes(key)
        ? phases.filter((p) => p !== key)
        : [...phases, key];
      return {
        ...prev,
        outage: { ...prev.outage, completedPhases: next },
      };
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Card title="Outage simulator">
        <div className="flex flex-col gap-4">
          <Field label="How long is the outage?" hint="6 hours to 7 days">
            <div className="flex items-center gap-3">
              <input
                className="field-input tnum"
                type="number"
                inputMode="numeric"
                min={MIN_OUTAGE_HOURS}
                max={MAX_OUTAGE_HOURS}
                step={1}
                value={outage.durationHours}
                onChange={(e) =>
                  update((prev) => ({
                    ...prev,
                    outage: {
                      ...prev.outage,
                      durationHours: parseHours(e.target.value),
                    },
                  }))
                }
              />
              <span className="shrink-0 text-sm text-ink-soft">hours</span>
            </div>
          </Field>

          <Field
            label="What has failed?"
            hint="tap everything that's out"
          >
            <div className="flex flex-wrap gap-2" role="group" aria-label="Failed services">
              {OUTAGE_RESOURCE_IDS.map((id) => {
                const active = outage.failing.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleFailing(id)}
                    className={active ? "btn" : "btn-quiet"}
                  >
                    {RESOURCE_LABELS[id]}
                  </button>
                );
              })}
            </div>
          </Field>

          <div className="border-t border-rule pt-4">
            <p className="mb-3 text-sm font-medium text-ink">How long each backup lasts</p>
            <ul className="flex flex-col">
              {result.failing.map((id) => {
                const resource = result.resources.find((r) => r.id === id);
                if (!resource) return null;
                return (
                  <li key={id} className="flex items-baseline justify-between gap-3 py-2">
                    <span className="text-sm text-ink-soft">{RESOURCE_LABELS[id]}</span>
                    <span
                      className={`tnum text-sm font-semibold ${
                        resource.unknown
                          ? "text-ink-faint"
                          : resource.covered
                            ? "text-sage"
                            : "text-ochre"
                      }`}
                    >
                      {resource.unknown
                        ? "not checked"
                        : resource.covered
                          ? "covered"
                          : `lasts ${formatHours(resource.hoursCovered)}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          {result.unknown.length > 0 ? (
            <p className="rounded-lg bg-sky-tint px-3 py-2 text-sm text-sky" role="status">
              Some supplies aren&rsquo;t checked yet — fill in what you have to see the
              full picture.
            </p>
          ) : null}

          {result.limiting ? (
            <div className="rounded-lg bg-ochre-tint px-3 py-2 text-sm text-ochre" role="status">
              <strong className="font-semibold">
                {RESOURCE_LABELS[result.limiting]} runs out first.
              </strong>{" "}
              {LIMITING_ACTIONS[result.limiting][0]}
            </div>
          ) : result.failing.length > 0 && result.unknown.length === 0 ? (
            <p className="rounded-lg bg-sage-tint px-3 py-2 text-sm text-sage" role="status">
              Your backups cover the whole outage. Good.
            </p>
          ) : null}
        </div>
      </Card>

      <Card title="Phone & battery">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink-soft">
            Work out how long your phone and power bank keep you connected.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Phone battery" hint="mAh">
              <input
                className="field-input tnum"
                type="number"
                inputMode="numeric"
                min={0}
                step={100}
                value={outage.phoneMah || ""}
                placeholder="e.g. 4000"
                onChange={(e) =>
                  setBatteryField("phoneMah", parseCount(e.target.value, 1_000_000))
                }
              />
            </Field>
            <Field label="Power bank" hint="mAh">
              <input
                className="field-input tnum"
                type="number"
                inputMode="numeric"
                min={0}
                step={100}
                value={outage.bankMah || ""}
                placeholder="e.g. 20000"
                onChange={(e) =>
                  setBatteryField("bankMah", parseCount(e.target.value, 1_000_000))
                }
              />
            </Field>
          </div>
          <Field label="Power bank efficiency" hint="%">
            <input
              className="field-input tnum"
              type="number"
              inputMode="numeric"
              min={1}
              max={100}
              step={1}
              value={outage.bankEfficiencyPercent}
              onChange={(e) =>
                setBatteryField("bankEfficiencyPercent", parsePercent(e.target.value, 85))
              }
            />
          </Field>
          <Field label="Phone use each day" hint="% of battery">
            <input
              className="field-input tnum"
              type="number"
              inputMode="numeric"
              min={1}
              max={100}
              step={5}
              value={outage.phoneDailyUsagePercent}
              onChange={(e) =>
                setBatteryField("phoneDailyUsagePercent", parsePercent(e.target.value, 100))
              }
            />
          </Field>

          {battery.fullCharges != null ? (
            <div className="rounded-lg bg-sage-tint px-3 py-2 text-sm text-sage" role="status">
              <span className="flex items-center gap-2">
                <Smartphone size={16} aria-hidden />
                The bank charges your phone{" "}
                <strong className="tnum">
                  {Math.round(battery.fullCharges * 10) / 10} times
                </strong>{" "}
                and keeps it alive about{" "}
                <strong className="tnum">{formatHours(battery.phoneAliveHours)}</strong>.
              </span>
            </div>
          ) : (
            <p className="text-xs text-ink-faint">
              Add your phone and power bank capacity to see how long they last.
            </p>
          )}
        </div>
      </Card>

      <Card title="Phases">
        <div className="flex flex-col gap-3">
          {outage.startedAt === "" ? (
            <button type="button" onClick={startOutage} className="btn w-full">
              <Clock size={17} aria-hidden />
              Start the outage clock
            </button>
          ) : (
            <div className="flex flex-col gap-2">
              <Field label="Outage started">
                <input
                  className="field-input tnum"
                  type="datetime-local"
                  value={toLocalInputValue(outage.startedAt)}
                  onChange={(e) =>
                    update((prev) => ({
                      ...prev,
                      outage: {
                        ...prev.outage,
                        startedAt: fromLocalInputValue(e.target.value),
                      },
                    }))
                  }
                />
              </Field>
              <p className="text-sm text-ink-soft" role="status">
                <Gauge size={15} className="mr-1 inline" aria-hidden />
                {elapsed == null ? "Just started" : `${formatHours(elapsed)} in`}
              </p>
            </div>
          )}

          <ul className="flex flex-col">
            {phases.map((phase, index) => {
              const done = outage.completedPhases.includes(phase.key);
              return (
                <li key={phase.key}>
                  <button
                    type="button"
                    onClick={() => togglePhase(phase.key)}
                    aria-pressed={done}
                    className="flex w-full items-start gap-3 px-1 py-2.5 text-left"
                  >
                    <span
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-bold ${
                        done
                          ? "border-sage-soft bg-sage-tint text-sage"
                          : "border-rule-strong bg-paper-raised text-transparent"
                      }`}
                    >
                      ✓
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block text-sm font-medium ${
                          done ? "text-ink-faint line-through" : "text-ink"
                        }`}
                      >
                        {index + 1}. {phase.title}
                      </span>
                      <span className="block text-xs text-ink-faint">{phase.subtitle}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {outage.startedAt !== "" || outage.completedPhases.length > 0 ? (
            <button type="button" onClick={resetOutage} className="btn-quiet w-full">
              <RotateCcw size={16} aria-hidden />
              Reset clock & phases (keeps your supplies)
            </button>
          ) : null}
        </div>
      </Card>
    </div>
  );
}

function parseCount(value: string, max: number): number {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(parsed, max);
}

function parsePercent(value: string, fallback: number): number {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(100, parsed);
}
