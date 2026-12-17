/*
 * Hearth — household emergency plan.
 *
 * Pure, client-safe model + arithmetic for the "Emergency plan" feature. Nothing
 * in here reads the network, the database, cookies or the DOM, so it can be
 * unit-tested in Node and reused by the print/export builder. Storage is a thin
 * wrapper in lib/emergency-plan-store.ts.
 *
 * Everything the user types is non-sensitive (a count of people, litres of
 * water, portions of food, ticks and a few write-in plan lines) and lives only
 * on this device, scoped to one household + one signed-in user.
 *
 * UK baseline (from the government "Be Ready" campaign, beready.campaign.gov.uk):
 * 3 litres of drinking water per person per day, plus extra for washing and
 * cooking. Food is tracked in ready-to-eat "portions" on the rough guide of
 * three a day per person — a planning estimate, not medical advice.
 */

export const DRINKING_WATER_LITRES_PER_PERSON_DAY = 3;
export const FOOD_PORTIONS_PER_PERSON_DAY = 3;

export const MIN_HOUSEHOLD_SIZE = 1;
export const MAX_HOUSEHOLD_SIZE = 20;
export const DEFAULT_HOUSEHOLD_SIZE = 2;

export const MAX_LITRES = 100_000;
export const MAX_PORTIONS = 100_000;

export const DURATION_OPTIONS = [3, 7] as const;
export type PlanDuration = (typeof DURATION_OPTIONS)[number];
export const DEFAULT_DURATION: PlanDuration = 3;

export const PLAN_VERSION = 1;

export type ChecklistId =
  | "torch"
  | "power_bank"
  | "first_aid"
  | "radio"
  | "warmth"
  | "documents"
  | "contacts";

export type ChecklistItem = {
  id: ChecklistId;
  label: string;
  hint: string;
};

/** The seven things the "Be Ready" checklist tracks. Kept as data so the
 *  interactive list, the printable plan and the tests all read one source. */
export const CHECKLIST_ITEMS: readonly ChecklistItem[] = [
  {
    id: "torch",
    label: "Torch and spare batteries",
    hint: "Torches are safer than candles.",
  },
  {
    id: "power_bank",
    label: "Charged power bank",
    hint: "To charge phones or medical devices.",
  },
  {
    id: "first_aid",
    label: "First aid kit and medicines",
    hint: "Include any regular medication, with time to reorder.",
  },
  {
    id: "radio",
    label: "Battery or wind-up radio",
    hint: "For news updates while the power is off.",
  },
  {
    id: "warmth",
    label: "Blankets and warm clothing",
    hint: "Homes cool quickly when the heating stops.",
  },
  {
    id: "documents",
    label: "Copies of important documents",
    hint: "Passport, insurance and medication details.",
  },
  {
    id: "contacts",
    label: "Important numbers on paper",
    hint: "Including anyone you would check on.",
  },
] as const;

export type FamilyPlan = {
  meetingPlace: string;
  backupMeetingPlace: string;
  trustedContact: string;
  schoolPickup: string;
  kitLocation: string;
};

export type EmergencyPlan = {
  version: typeof PLAN_VERSION;
  householdSize: number;
  durationDays: PlanDuration;
  /** Litres of drinking water actually on hand. */
  drinkingWaterLitres: number;
  /** Litres of extra water on hand, for cooking and washing (on top of drinking). */
  washingWaterLitres: number;
  /** Ready-to-eat portions actually on hand (rough guide: 3 per person per day). */
  foodPortions: number;
  checklist: Record<ChecklistId, boolean>;
  /** ISO date (yyyy-mm-dd) for the next kit review, or "" when unset. */
  reviewDate: string;
  familyPlan: FamilyPlan;
  /** ISO timestamp of the last change. */
  updatedAt: string;
  /** ISO timestamp of the last "save offline / print" action, or null. */
  savedAt: string | null;
};

export const EMPTY_FAMILY_PLAN: FamilyPlan = {
  meetingPlace: "",
  backupMeetingPlace: "",
  trustedContact: "",
  schoolPickup: "",
  kitLocation: "",
};

function emptyChecklist(): Record<ChecklistId, boolean> {
  const checklist = {} as Record<ChecklistId, boolean>;
  for (const item of CHECKLIST_ITEMS) checklist[item.id] = false;
  return checklist;
}

export function emptyPlan(now: Date = new Date()): EmergencyPlan {
  return {
    version: PLAN_VERSION,
    householdSize: DEFAULT_HOUSEHOLD_SIZE,
    durationDays: DEFAULT_DURATION,
    drinkingWaterLitres: 0,
    washingWaterLitres: 0,
    foodPortions: 0,
    checklist: emptyChecklist(),
    reviewDate: "",
    familyPlan: { ...EMPTY_FAMILY_PLAN },
    updatedAt: now.toISOString(),
    savedAt: null,
  };
}

/* ------------------------------------------------------------------ */
/* Sanitising                                                          */
/* ------------------------------------------------------------------ */

function clampInteger(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

function isPlanDuration(value: unknown): value is PlanDuration {
  return value === 3 || value === 7;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function cleanText(value: unknown, maxLength = 120): string {
  if (typeof value !== "string") return "";
  return value.slice(0, maxLength).trim();
}

function cleanOptionalTs(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return ISO_TS_RE.test(value) ? value : null;
}

/**
 * Turns anything (localStorage, a stale shape, a hand-edited object) back into
 * a valid EmergencyPlan. Never throws: an unreadable value yields a fresh plan.
 */
export function sanitisePlan(raw: unknown, now: Date = new Date()): EmergencyPlan {
  const base = emptyPlan(now);
  if (raw == null || typeof raw !== "object") return base;

  const record = raw as Record<string, unknown>;

  const checklist = emptyChecklist();
  const rawChecklist = record.checklist;
  if (rawChecklist != null && typeof rawChecklist === "object") {
    for (const item of CHECKLIST_ITEMS) {
      const value = (rawChecklist as Record<string, unknown>)[item.id];
      checklist[item.id] = value === true;
    }
  }

  const rawFamilyPlan =
    record.familyPlan != null && typeof record.familyPlan === "object"
      ? (record.familyPlan as Record<string, unknown>)
      : {};

  const familyPlan: FamilyPlan = {
    meetingPlace: cleanText(rawFamilyPlan.meetingPlace),
    backupMeetingPlace: cleanText(rawFamilyPlan.backupMeetingPlace),
    trustedContact: cleanText(rawFamilyPlan.trustedContact),
    schoolPickup: cleanText(rawFamilyPlan.schoolPickup),
    kitLocation: cleanText(rawFamilyPlan.kitLocation),
  };

  const reviewDate =
    typeof record.reviewDate === "string" && ISO_DATE_RE.test(record.reviewDate)
      ? record.reviewDate
      : "";

  return {
    version: PLAN_VERSION,
    householdSize: clampInteger(
      record.householdSize,
      MIN_HOUSEHOLD_SIZE,
      MAX_HOUSEHOLD_SIZE,
      DEFAULT_HOUSEHOLD_SIZE,
    ),
    durationDays: isPlanDuration(record.durationDays) ? record.durationDays : DEFAULT_DURATION,
    drinkingWaterLitres: clampInteger(record.drinkingWaterLitres, 0, MAX_LITRES, 0),
    washingWaterLitres: clampInteger(record.washingWaterLitres, 0, MAX_LITRES, 0),
    foodPortions: clampInteger(record.foodPortions, 0, MAX_PORTIONS, 0),
    checklist,
    reviewDate,
    familyPlan,
    updatedAt: cleanOptionalTs(record.updatedAt) ?? now.toISOString(),
    savedAt: cleanOptionalTs(record.savedAt),
  };
}

/* ------------------------------------------------------------------ */
/* Storage key                                                         */
/* ------------------------------------------------------------------ */

/** One plan per household AND per signed-in user — never shared between either. */
export function storageKey(householdId: string, userId: string): string {
  return `hearth.emergency-plan.v${PLAN_VERSION}.${householdId}.${userId}`;
}

/* ------------------------------------------------------------------ */
/* Arithmetic                                                          */
/* ------------------------------------------------------------------ */

export function drinkingWaterTargetLitres(size: number, days: number): number {
  return size * days * DRINKING_WATER_LITRES_PER_PERSON_DAY;
}

/** Days the drinking water on hand would last, as a raw (fractional) number. */
export function drinkingWaterDaysCovered(size: number, litres: number): number {
  if (size <= 0) return 0;
  return litres / (size * DRINKING_WATER_LITRES_PER_PERSON_DAY);
}

export function drinkingWaterShortfallLitres(size: number, days: number, litres: number): number {
  return Math.max(0, drinkingWaterTargetLitres(size, days) - litres);
}

export function foodTargetPortions(size: number, days: number): number {
  return size * days * FOOD_PORTIONS_PER_PERSON_DAY;
}

/** Days the ready-to-eat food on hand would last (3 portions per person per day). */
export function foodDaysCovered(size: number, portions: number): number {
  if (size <= 0) return 0;
  return portions / (size * FOOD_PORTIONS_PER_PERSON_DAY);
}

export function foodShortfallPortions(size: number, days: number, portions: number): number {
  return Math.max(0, foodTargetPortions(size, days) - portions);
}

/** Rounds to one decimal place (4 -> 4, 2.666 -> 2.7). */
export function roundToTenths(value: number): number {
  return Math.round(value * 10) / 10;
}

/** "3 days", "2.7 days", "0 days" — for the days-covered readouts. */
export function formatDays(days: number): string {
  const rounded = roundToTenths(days);
  const label = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${label} ${rounded === 1 ? "day" : "days"}`;
}

/* ------------------------------------------------------------------ */
/* Review date + change detection                                      */
/* ------------------------------------------------------------------ */

/** A sensible next review date: six months out, per "Be Ready" guidance. */
export function defaultReviewDate(today: Date = new Date()): string {
  const due = new Date(today);
  due.setMonth(due.getMonth() + 6);
  return toIsoDate(due);
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** True when a review date is set and has arrived (or passed). */
export function isReviewDue(reviewDate: string, todayIso: string): boolean {
  return reviewDate !== "" && reviewDate <= todayIso;
}

/**
 * A stable signature of the user-facing content, for the "changed since your
 * last save" nudge. Deliberately excludes updatedAt/savedAt so saving does not
 * itself make the plan look unsaved again.
 */
export function planContentFingerprint(plan: EmergencyPlan): string {
  const checklistIds = (Object.keys(plan.checklist) as ChecklistId[])
    .filter((id) => plan.checklist[id])
    .sort();
  return JSON.stringify({
    householdSize: plan.householdSize,
    durationDays: plan.durationDays,
    drinkingWaterLitres: plan.drinkingWaterLitres,
    washingWaterLitres: plan.washingWaterLitres,
    foodPortions: plan.foodPortions,
    checklistIds,
    reviewDate: plan.reviewDate,
    familyPlan: plan.familyPlan,
  });
}
