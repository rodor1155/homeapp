"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BellRing,
  Check,
  Download,
  Minus,
  Plus,
  PlugZap,
  Printer,
  Users,
} from "lucide-react";
import { Card, Field } from "@/components/ui";
import {
  CHECKLIST_ITEMS,
  DURATION_OPTIONS,
  MAX_HOUSEHOLD_SIZE,
  MIN_HOUSEHOLD_SIZE,
  defaultReviewDate,
  drinkingWaterDaysCovered,
  drinkingWaterShortfallLitres,
  drinkingWaterTargetLitres,
  emptyPlan,
  foodDaysCovered,
  foodShortfallPortions,
  foodTargetPortions,
  formatDays,
  isReviewDue,
  planContentFingerprint,
  sanitisePlan,
  toIsoDate,
  type ChecklistId,
  type EmergencyPlan,
  type PlanDuration,
} from "@/lib/emergency-plan";
import {
  buildFamilyPlanHtml,
  type LocaleLabel,
} from "@/lib/emergency-plan-export";
import {
  loadPlan,
  savePlan,
} from "@/lib/emergency-plan-store";
import { useIsCapacitorNative } from "@/lib/use-is-capacitor-native";
import PowerCutNow from "./PowerCutNow";
import OutageSimulator from "./OutageSimulator";
import PreparePanel from "./PreparePanel";
import FoodPlanner from "./FoodPlanner";
import FuelCalculator from "./FuelCalculator";
import WaterProviders from "./WaterProviders";
import WarmRoomPlanner from "./WarmRoomPlanner";
import EmergencyEnergyContacts from "./EmergencyEnergyContacts";
import BackupPanel from "./BackupPanel";

type Props = {
  householdId: string;
  userId: string;
  householdName: string;
  locale: LocaleLabel;
  openPowerCutNow: boolean;
};

type ViewId = "readiness" | "prepare" | "alerts" | "now";

const VIEWS: { id: ViewId; label: string }[] = [
  { id: "readiness", label: "Readiness" },
  { id: "prepare", label: "Prepare" },
  { id: "alerts", label: "Alerts" },
  { id: "now", label: "Now" },
];

function parseCount(value: string, max: number): number {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(parsed, max);
}

function formatSavedAt(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function downloadHtml(html: string, filename: string): boolean {
  try {
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

/** Prints the self-contained plan via a hidden iframe. Returns false when the
 *  print path is unavailable, so the caller can fall back to a download. */
function printHtml(html: string): boolean {
  try {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument;
    if (!doc) {
      iframe.remove();
      return false;
    }
    doc.open();
    doc.write(html);
    doc.close();

    iframe.onload = () => {
      window.setTimeout(() => iframe.contentWindow?.print(), 150);
    };
    window.setTimeout(() => iframe.contentWindow?.print(), 500);
    window.setTimeout(() => iframe.remove(), 60_000);
    return true;
  } catch {
    return false;
  }
}

export default function EmergencyPlanClient({
  householdId,
  userId,
  householdName,
  locale,
  openPowerCutNow,
}: Props) {
  const inNativeShell = useIsCapacitorNative();
  const [plan, setPlan] = useState<EmergencyPlan>(() => emptyPlan());
  const [loaded, setLoaded] = useState(false);
  const [storageOk, setStorageOk] = useState(true);
  const [lastSavedFingerprint, setLastSavedFingerprint] = useState<string | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [powerCutNow, setPowerCutNow] = useState(openPowerCutNow);
  const [view, setView] = useState<ViewId>("readiness");
  const [includeNotes, setIncludeNotes] = useState(false);
  const noticeTimer = useRef<number | null>(null);

  // Load the device-local plan once, after hydration, to avoid an SSR mismatch.
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const { plan: stored, storageOk: ok } = loadPlan(householdId, userId);
      setPlan(stored);
      setStorageOk(ok);
      setLastSavedFingerprint(
        stored.savedAt ? planContentFingerprint(stored) : null,
      );
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [householdId, userId]);

  const todayIso = useMemo(() => toIsoDate(new Date()), []);
  const fingerprint = useMemo(() => planContentFingerprint(plan), [plan]);
  const dirty =
    loaded && lastSavedFingerprint !== null && fingerprint !== lastSavedFingerprint;

  function flash(message: string) {
    setNotice(message);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 6000);
  }

  /** The single write path: sanitise, set state, and persist to this device. */
  function commit(next: EmergencyPlan) {
    const clean = sanitisePlan(next);
    setPlan(clean);
    setStorageOk(savePlan(householdId, userId, clean));
  }

  function update(mutator: (prev: EmergencyPlan) => EmergencyPlan) {
    commit({
      ...mutator(plan),
      updatedAt: new Date().toISOString(),
    });
  }

  function setHouseholdSize(size: number) {
    update((prev) => ({ ...prev, householdSize: size }));
  }

  function setDuration(days: PlanDuration) {
    update((prev) => ({ ...prev, durationDays: days }));
  }

  function toggleChecklist(id: ChecklistId) {
    update((prev) => ({
      ...prev,
      checklist: { ...prev.checklist, [id]: !prev.checklist[id] },
    }));
  }

  function setFamilyPlanField(key: keyof EmergencyPlan["familyPlan"], value: string) {
    update((prev) => ({
      ...prev,
      familyPlan: { ...prev.familyPlan, [key]: value },
    }));
  }

  function markSaved() {
    const fp = planContentFingerprint(plan);
    commit({ ...plan, savedAt: new Date().toISOString() });
    setLastSavedFingerprint(fp);
  }

  function handleImport(next: EmergencyPlan) {
    commit({ ...next, updatedAt: new Date().toISOString() });
    setLastSavedFingerprint(null); // imported, not yet saved to a file here
  }

  const htmlForExport = useMemo(
    () =>
      buildFamilyPlanHtml(plan, {
        locale,
        householdName,
        generatedAt: new Date().toLocaleString("en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
        }),
        includeSensitiveNotes: includeNotes,
      }),
    [plan, locale, householdName, includeNotes],
  );

  function handleSaveOffline() {
    const ok = downloadHtml(
      htmlForExport,
      `hearth-emergency-plan-${todayIso}.html`,
    );
    if (ok) {
      markSaved();
      flash("Saved to this device — open it any time, no signal needed.");
    } else {
      flash("Sorry — this device would not let us save the file.");
    }
  }

  function handlePrint() {
    if (inNativeShell) {
      const ok = downloadHtml(
        htmlForExport,
        `hearth-emergency-plan-${todayIso}.html`,
      );
      if (ok) {
        markSaved();
        flash(
          "Printing is not available in the app, so the plan was saved instead — print it from the file.",
        );
      } else {
        flash("Sorry — this device would not let us save the file.");
      }
      return;
    }

    const printed = printHtml(htmlForExport);
    if (printed) {
      markSaved();
      flash("Sent to your printer.");
    } else {
      const ok = downloadHtml(
        htmlForExport,
        `hearth-emergency-plan-${todayIso}.html`,
      );
      if (ok) {
        markSaved();
        flash("Printing was blocked, so the plan was saved instead.");
      } else {
        flash("Sorry — we could not print or save the plan here.");
      }
    }
  }

  const drinkingTarget = drinkingWaterTargetLitres(
    plan.householdSize,
    plan.durationDays,
  );
  const drinkingShortfall = drinkingWaterShortfallLitres(
    plan.householdSize,
    plan.durationDays,
    plan.drinkingWaterLitres,
  );
  const foodTarget = foodTargetPortions(plan.householdSize, plan.durationDays);
  const foodShortfall = foodShortfallPortions(
    plan.householdSize,
    plan.durationDays,
    plan.foodPortions,
  );

  const reviewDue =
    plan.reviewDate !== "" && isReviewDue(plan.reviewDate, todayIso);

  return (
    <div className="flex flex-col gap-4">
      <div className="px-1">
        <h1 className="text-2xl">Emergency plan</h1>
        <p className="mt-0.5 text-sm text-ink-soft">
          A calm plan for a power cut or other outage at {householdName}.
        </p>
      </div>

      {/* Four-way hierarchy: Readiness · Prepare · Alerts · Now. */}
      <nav
        role="tablist"
        aria-label="Emergency sections"
        className="grid grid-cols-4 gap-1 rounded-pill border border-rule bg-paper-raised p-1"
      >
        {VIEWS.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setView(item.id)}
              className={`rounded-pill px-2 py-2 text-xs font-semibold sm:text-sm ${
                active ? "bg-navy text-paper-raised" : "text-ink-soft"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Always one tap away, whatever section you're in. */}
      <button
        type="button"
        onClick={() => setPowerCutNow(true)}
        className="btn-accent w-full"
      >
        <PlugZap size={17} strokeWidth={2} aria-hidden />
        Power cut now
      </button>

      {view === "readiness" ? (
        <div className="flex flex-col gap-4">
          <Card title="Your household">
            <div className="flex flex-col gap-4">
              <Field label="How many people" hint="including children">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    className="btn-quiet h-11 w-11 shrink-0 p-0"
                    aria-label="Fewer people"
                    disabled={plan.householdSize <= MIN_HOUSEHOLD_SIZE}
                    onClick={() => setHouseholdSize(plan.householdSize - 1)}
                  >
                    <Minus size={18} strokeWidth={2} aria-hidden />
                  </button>
                  <span
                    aria-live="polite"
                    className="tnum min-w-[3rem] text-center text-xl font-semibold text-ink"
                  >
                    {plan.householdSize}
                  </span>
                  <button
                    type="button"
                    className="btn-quiet h-11 w-11 shrink-0 p-0"
                    aria-label="More people"
                    disabled={plan.householdSize >= MAX_HOUSEHOLD_SIZE}
                    onClick={() => setHouseholdSize(plan.householdSize + 1)}
                  >
                    <Plus size={18} strokeWidth={2} aria-hidden />
                  </button>
                  <span
                    aria-hidden
                    className="flex h-11 w-11 items-center justify-center rounded-pill bg-sage-tint text-sage"
                  >
                    <Users size={18} strokeWidth={1.9} />
                  </span>
                </div>
              </Field>

              <Field label="Plan for" hint="3 days is the standard">
                <div className="flex gap-2" role="group" aria-label="Plan duration">
                  {DURATION_OPTIONS.map((days) => (
                    <button
                      key={days}
                      type="button"
                      aria-pressed={plan.durationDays === days}
                      onClick={() => setDuration(days)}
                      className={
                        plan.durationDays === days ? "btn" : "btn-quiet"
                      }
                    >
                      {days} days
                    </button>
                  ))}
                </div>
              </Field>
            </div>
          </Card>

          <Card title="Water">
            <div className="flex flex-col gap-4">
              <Field label="Drinking water on hand" hint="litres, roughly">
                <input
                  className="field-input tnum"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={plan.drinkingWaterLitres}
                  onChange={(e) =>
                    update((prev) => ({
                      ...prev,
                      drinkingWaterLitres: parseCount(e.target.value, 100_000),
                    }))
                  }
                />
              </Field>
              <p className="text-sm text-ink-soft">
                You need{" "}
                <strong className="tnum text-ink">
                  {drinkingTarget} litres
                </strong>{" "}
                for {plan.householdSize}{" "}
                {plan.householdSize === 1 ? "person" : "people"} for{" "}
                {plan.durationDays} days (3 litres each per day for drinking).
              </p>
              <p
                className={`rounded-lg px-3 py-2 text-sm ${
                  drinkingShortfall > 0
                    ? "bg-ochre-tint text-ochre"
                    : "bg-sage-tint text-sage"
                }`}
                role="status"
              >
                {drinkingShortfall > 0 ? (
                  <>
                    Covers{" "}
                    <strong className="tnum">
                      {formatDays(
                        drinkingWaterDaysCovered(
                          plan.householdSize,
                          plan.drinkingWaterLitres,
                        ),
                      )}
                    </strong>{" "}
                    — short by{" "}
                    <strong className="tnum">{drinkingShortfall} litres</strong>.
                  </>
                ) : (
                  <>
                    Covers{" "}
                    <strong className="tnum">
                      {formatDays(
                        drinkingWaterDaysCovered(
                          plan.householdSize,
                          plan.drinkingWaterLitres,
                        ),
                      )}
                    </strong>{" "}
                    — you have enough for {plan.durationDays} days.
                  </>
                )}
              </p>

              <div className="border-t border-rule pt-4">
                <Field
                  label="Extra water for cooking & washing"
                  hint="on top of drinking water"
                >
                  <input
                    className="field-input tnum"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={plan.washingWaterLitres}
                    onChange={(e) =>
                      update((prev) => ({
                        ...prev,
                        washingWaterLitres: parseCount(e.target.value, 100_000),
                      }))
                    }
                  />
                </Field>
                <p className="margin-note mt-2">
                  There&rsquo;s no fixed amount — just track what you have for
                  cooking and washing, separate from drinking water.
                </p>
              </div>
            </div>
          </Card>

          <Card title="Ready-to-eat food">
            <div className="flex flex-col gap-3">
              <Field label="Portions on hand" hint="no cooking or fridge needed">
                <input
                  className="field-input tnum"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={plan.foodPortions}
                  onChange={(e) =>
                    update((prev) => ({
                      ...prev,
                      foodPortions: parseCount(e.target.value, 100_000),
                    }))
                  }
                />
              </Field>
              <p className="text-sm text-ink-soft">
                Aim for{" "}
                <strong className="tnum text-ink">{foodTarget} portions</strong>{" "}
                (a rough guide of 3 per person per day) — tinned, dried or other
                food that needs no cooking.
              </p>
              <p
                className={`rounded-lg px-3 py-2 text-sm ${
                  foodShortfall > 0
                    ? "bg-ochre-tint text-ochre"
                    : "bg-sage-tint text-sage"
                }`}
                role="status"
              >
                {foodShortfall > 0 ? (
                  <>
                    Covers{" "}
                    <strong className="tnum">
                      {formatDays(
                        foodDaysCovered(plan.householdSize, plan.foodPortions),
                      )}
                    </strong>{" "}
                    — short by{" "}
                    <strong className="tnum">{foodShortfall} portions</strong>.
                  </>
                ) : (
                  <>
                    Covers{" "}
                    <strong className="tnum">
                      {formatDays(
                        foodDaysCovered(plan.householdSize, plan.foodPortions),
                      )}
                    </strong>{" "}
                    — you have enough for {plan.durationDays} days.
                  </>
                )}
              </p>
              <p className="text-xs text-ink-faint">
                Food that doesn&rsquo;t need cooking or heating, with a long shelf
                life.
              </p>
            </div>
          </Card>

          <Card title="Checklist">
            <ul className="flex flex-col">
              {CHECKLIST_ITEMS.map((item) => {
                const ticked = plan.checklist[item.id] === true;
                return (
                  <li key={item.id}>
                    <label
                      className={`flex cursor-pointer items-start gap-3 px-1 py-2.5 ${
                        ticked ? "opacity-80" : ""
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
                          ticked
                            ? "border-sage-soft bg-sage-tint text-sage"
                            : "border-rule-strong bg-paper-raised text-transparent"
                        }`}
                      >
                        <Check size={15} strokeWidth={3} aria-hidden />
                      </span>
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={ticked}
                        onChange={() => toggleChecklist(item.id)}
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block text-sm font-medium ${
                            ticked ? "text-ink-faint line-through" : "text-ink"
                          }`}
                        >
                          {item.label}
                        </span>
                        <span className="block text-xs text-ink-faint">
                          {item.hint}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>

            <div className="mt-3 border-t border-rule pt-4">
              <Field
                label="Next review date"
                hint="aim for every six months"
              >
                <input
                  className="field-input tnum"
                  type="date"
                  value={plan.reviewDate}
                  onChange={(e) =>
                    update((prev) => ({ ...prev, reviewDate: e.target.value }))
                  }
                />
              </Field>
              {plan.reviewDate === "" ? (
                <button
                  type="button"
                  className="text-action mt-2 text-sm"
                  onClick={() =>
                    update((prev) => ({
                      ...prev,
                      reviewDate: defaultReviewDate(new Date()),
                    }))
                  }
                >
                  Set it for six months from now
                </button>
              ) : reviewDue ? (
                <p className="margin-note mt-2" role="status">
                  Review is due — check expiry dates and swap anything that needs
                  replacing.
                </p>
              ) : (
                <p className="mt-2 text-xs text-ink-faint">
                  Next review: {plan.reviewDate}
                </p>
              )}
            </div>
          </Card>

          <Card title="Your family plan">
            <p className="mb-3 text-sm text-ink-soft">
              Write these by hand on the printed plan, or type them here. They stay
              on this device only.
            </p>
            <div className="flex flex-col gap-3">
              <Field label="Meeting place" hint="if you can't get home">
                <input
                  className="field-input"
                  value={plan.familyPlan.meetingPlace}
                  maxLength={120}
                  onChange={(e) => setFamilyPlanField("meetingPlace", e.target.value)}
                />
              </Field>
              <Field label="Backup meeting place">
                <input
                  className="field-input"
                  value={plan.familyPlan.backupMeetingPlace}
                  maxLength={120}
                  onChange={(e) =>
                    setFamilyPlanField("backupMeetingPlace", e.target.value)
                  }
                />
              </Field>
              <Field label="Trusted contact">
                <input
                  className="field-input"
                  value={plan.familyPlan.trustedContact}
                  maxLength={120}
                  onChange={(e) => setFamilyPlanField("trustedContact", e.target.value)}
                />
              </Field>
              <Field label="School / childcare pickup">
                <input
                  className="field-input"
                  value={plan.familyPlan.schoolPickup}
                  maxLength={120}
                  onChange={(e) => setFamilyPlanField("schoolPickup", e.target.value)}
                />
              </Field>
              <Field label="Emergency kit kept at">
                <input
                  className="field-input"
                  value={plan.familyPlan.kitLocation}
                  maxLength={120}
                  onChange={(e) => setFamilyPlanField("kitLocation", e.target.value)}
                />
              </Field>
            </div>
          </Card>

          <Card title="Save & print">
            <div className="flex flex-col gap-3">
              {!storageOk ? (
                <p className="rounded-lg bg-oxblood-tint px-3 py-2 text-sm text-oxblood" role="status">
                  This device won&rsquo;t remember your plan. Save a copy before you
                  leave, or your changes will be lost.
                </p>
              ) : null}

              <label className="flex cursor-pointer items-start gap-2 text-sm text-ink-soft">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4"
                  checked={includeNotes}
                  onChange={(e) => setIncludeNotes(e.target.checked)}
                />
                <span>
                  Include private medicine and contact notes in the saved and
                  printed plan
                </span>
              </label>

              <button
                type="button"
                onClick={handleSaveOffline}
                className="btn w-full"
              >
                <Download size={17} strokeWidth={2} aria-hidden />
                Save offline
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="btn-quiet w-full"
              >
                <Printer size={17} strokeWidth={2} aria-hidden />
                Print / save as PDF
              </button>

              <p className="text-xs text-ink-faint" role="status">
                {!loaded
                  ? "Loading…"
                  : dirty
                    ? "Changed since your last save — save again."
                    : plan.savedAt
                      ? `Last saved ${formatSavedAt(plan.savedAt)}.`
                      : "Not saved yet — save a copy you can open with no signal."}
              </p>
              {notice ? (
                <p className="text-sm text-sage" role="status">
                  {notice}
                </p>
              ) : null}

              <p className="border-t border-rule pt-3 text-xs text-ink-faint">
                The saved file works on its own — no app, internet or login needed.
                It&rsquo;s your only copy away from this device, so save again after
                you change anything.
              </p>
            </div>
          </Card>

          <BackupPanel
            plan={plan}
            onImport={handleImport}
            onMessage={flash}
          />
        </div>
      ) : null}

      {view === "prepare" ? (
        <div className="flex flex-col gap-4">
          <PreparePanel plan={plan} update={update} />
          <WarmRoomPlanner plan={plan} update={update} />
          <FoodPlanner plan={plan} update={update} />
          <FuelCalculator plan={plan} update={update} />
          <WaterProviders />
        </div>
      ) : null}

      {view === "alerts" ? (
        <div className="flex flex-col gap-4">
          <Card title="Live alerts">
            <div className="flex items-start gap-3">
              <span
                aria-hidden
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-pill bg-ochre-tint text-ochre"
              >
                <BellRing size={22} strokeWidth={2} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-ink">
                  Outage and weather alerts for your area are on the{" "}
                  <Link href="/emergency/alerts" className="text-action">
                    Live alerts
                  </Link>{" "}
                  page, and reported incidents are on the{" "}
                  <Link href="/emergency/incidents" className="text-action">
                    Incidents
                  </Link>{" "}
                  page.
                </p>
                <p className="mt-1 text-xs text-ink-faint">
                  Both need an internet connection to refresh — while you&rsquo;re
                  offline they&rsquo;ll show what was last loaded. Your readiness
                  plan and &ldquo;Power cut now&rdquo; steps keep working offline.
                </p>
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {view === "now" ? (
        <div className="flex flex-col gap-4">
          <EmergencyEnergyContacts locale={locale} />
          <OutageSimulator plan={plan} locale={locale} update={update} />
        </div>
      ) : null}

      <p className="px-1 text-center text-xs text-ink-faint">
        <span className="mr-1 inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-sage" aria-hidden />
          Stored on this device only
        </span>
        <span className="mx-1">·</span>
        Guidance: beready.campaign.gov.uk and london-fire.gov.uk
      </p>

      {powerCutNow ? (
        <PowerCutNow locale={locale} onClose={() => setPowerCutNow(false)} />
      ) : null}
    </div>
  );
}
