/*
 * Hearth — household emergency plan.
 *
 * Pure, client-safe model + arithmetic for the "Emergency" feature. Nothing in
 * here reads the network, the database, cookies or the DOM, so it can be
 * unit-tested in Node and reused by the print/export builder. Storage is a thin
 * wrapper in lib/emergency-plan-store.ts.
 *
 * Everything the user types is non-sensitive planning data (counts of people,
 * litres of water, portions of food, stored supplies, a few write-in lines)
 * and lives only on this device, scoped to one household + one signed-in user.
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

/**
 * The storage-key version. Kept at 1 deliberately: later schema versions are
 * additive (new optional sections defaulted in), so existing records keep the
 * same key and are migrated in place by sanitisePlan — no data loss. The
 * schema shape itself is stamped into each record as `schemaVersion`.
 */
export const PLAN_VERSION = 1;
export const SCHEMA_VERSION = 3;

/* Outage simulator defaults (hours) — 6 hours to 7 days (168 hours). */
export const MIN_OUTAGE_HOURS = 6;
export const MAX_OUTAGE_HOURS = 168;
export const DEFAULT_OUTAGE_HOURS = 24;
export const DEFAULT_BANK_EFFICIENCY_PERCENT = 85;
export const DEFAULT_PHONE_DAILY_USAGE_PERCENT = 100;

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

/* ------------------------------------------------------------------ */
/* Warm-room planner                                                   */
/* ------------------------------------------------------------------ */

export type WarmRoomChecklistId =
  | "oneRoom"
  | "layers"
  | "blankets"
  | "curtains"
  | "unusedRooms"
  | "safeHeat";

export type WarmRoomChecklistItem = {
  id: WarmRoomChecklistId;
  label: string;
  hint: string;
};

/**
 * The conservative warm-room steps. Deliberately limited to a single room:
 * layered clothing, blankets, closing curtains and unused rooms, and never
 * running an outdoor stove, barbecue, heater or generator indoors (carbon
 * monoxide). Aligned with London Fire Brigade "Be Ready" guidance.
 */
export const WARM_ROOM_CHECKLIST_ITEMS: readonly WarmRoomChecklistItem[] = [
  {
    id: "oneRoom",
    label: "Pick one room to stay warm in",
    hint: "Heat one room, not the whole home — and stay in it.",
  },
  {
    id: "layers",
    label: "Have layers of clothing ready",
    hint: "Several thin layers keep you warmer than one thick layer.",
  },
  {
    id: "blankets",
    label: "Blankets within reach",
    hint: "Wrap up, including your head and feet.",
  },
  {
    id: "curtains",
    label: "Close the curtains",
    hint: "Keeps the warmth in as it gets dark.",
  },
  {
    id: "unusedRooms",
    label: "Close doors to rooms you're not using",
    hint: "Keep the heat in the one room you're in.",
  },
  {
    id: "safeHeat",
    label: "No outdoor stoves, BBQs or generators indoors",
    hint: "They give off deadly carbon monoxide — use them outside only.",
  },
] as const;

export type WarmRoomPlanner = {
  /** The single room chosen to stay warm in. One room only — never several. */
  room: string;
  /** ISO date (yyyy-mm-dd) the warm-room plan was last reviewed, or "" when unset. */
  reviewDate: string;
  checklist: Record<WarmRoomChecklistId, boolean>;
};

export type FamilyPlan = {
  meetingPlace: string;
  backupMeetingPlace: string;
  trustedContact: string;
  schoolPickup: string;
  kitLocation: string;
};

/* ------------------------------------------------------------------ */
/* Preparedness (inventory, medicines, documents, contacts)            */
/* ------------------------------------------------------------------ */

export type InventoryCategory =
  | "water"
  | "food"
  | "heat"
  | "light"
  | "power"
  | "hygiene"
  | "firstAid"
  | "communications"
  | "documents"
  | "other";

export const INVENTORY_CATEGORIES: readonly InventoryCategory[] = [
  "water",
  "food",
  "heat",
  "light",
  "power",
  "hygiene",
  "firstAid",
  "communications",
  "documents",
  "other",
];

/** "" = for everyone; "baby" / "pets" = only shown for those households. */
export type OptionalGroup = "" | "baby" | "pets";

export type InventoryItem = {
  id: string;
  name: string;
  category: InventoryCategory;
  /** Amount on hand. null = not checked yet (unknown), 0 = checked and empty. */
  quantity: number | null;
  /** Target per person. null = not scaled by household size. */
  perPerson: number | null;
  unit: string;
  /** ISO date (yyyy-mm-dd) for the next review/expiry, or "" when unset. */
  reviewDate: string;
  optional: OptionalGroup;
};

export type MedicineKind = "prescription" | "overTheCounter";

export type MedicineItem = {
  id: string;
  name: string;
  kind: MedicineKind;
  /** Amount on hand. null = unknown. No doses are ever stored. */
  amount: number | null;
  unit: string;
  note: string;
};

export type DocumentItem = {
  id: string;
  name: string;
  location: string;
  haveCopy: boolean;
};

export type ContactItem = {
  id: string;
  name: string;
  role: string;
  phone: string;
  note: string;
};

export type Preparedness = {
  hasBaby: boolean;
  hasPets: boolean;
  inventory: InventoryItem[];
  medicines: MedicineItem[];
  documents: DocumentItem[];
  contacts: ContactItem[];
  /** ISO date for the next kit review, or "" when unset. */
  kitReviewDate: string;
  hygienePlan: string;
  heatPlan: string;
  waterPlan: string;
};

/* ------------------------------------------------------------------ */
/* Outage simulator + battery calculator                               */
/* ------------------------------------------------------------------ */

export type OutageResourceId = "power" | "water" | "comms" | "supply";

export const OUTAGE_RESOURCE_IDS: readonly OutageResourceId[] = [
  "power",
  "water",
  "comms",
  "supply",
];

export type OutagePhaseKey = "hour" | "day" | "threeDays";

export type OutageState = {
  /** Outage length in hours, clamped 6..168. */
  durationHours: number;
  /** Which services have failed in this scenario. */
  failing: OutageResourceId[];
  /** ISO timestamp of the start, or "" when not started. */
  startedAt: string;
  completedPhases: OutagePhaseKey[];
  /** Phone battery capacity in mAh. 0 = unknown. */
  phoneMah: number;
  /** Power bank capacity in mAh. 0 = unknown. */
  bankMah: number;
  /** Power bank efficiency, 1..100. */
  bankEfficiencyPercent: number;
  /** Phone battery used per day, 1..100. */
  phoneDailyUsagePercent: number;
};

/* ------------------------------------------------------------------ */
/* Food planner + fuel                                                 */
/* ------------------------------------------------------------------ */

export type MealSlot = {
  /** Dish name, or "" when unplanned. */
  name: string;
  /** Portions for the household (defaults to household size when planned). */
  portions: number;
  /** Estimated kcal per portion. 0 = unknown. */
  kcal: number;
  /** Estimated protein grams per portion. 0 = unknown. */
  proteinG: number;
};

export type MealSlotKey = "breakfast" | "lunch" | "dinner" | "snack";
export const MEAL_SLOT_KEYS: readonly MealSlotKey[] = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
];

export type FoodDay = Record<MealSlotKey, MealSlot>;

export type FoodPlannerState = {
  /** Seven days, Monday → Sunday. */
  days: FoodDay[];
};

export type FuelAppliance = {
  id: string;
  name: string;
  /** Power draw in watts. null = unknown. */
  watts: number | null;
  minutesPerUse: number;
  usesPerDay: number;
};

export type FuelState = {
  appliances: FuelAppliance[];
  /** Stored energy to run them, in watt-hours. null = unknown. */
  storedEnergyWh: number | null;
};

/* ------------------------------------------------------------------ */
/* Plan                                                               */
/* ------------------------------------------------------------------ */

export type EmergencyPlan = {
  version: typeof PLAN_VERSION;
  schemaVersion: typeof SCHEMA_VERSION;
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
  preparedness: Preparedness;
  outage: OutageState;
  foodPlanner: FoodPlannerState;
  fuel: FuelState;
  warmRoom: WarmRoomPlanner;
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

export function emptyPreparedness(): Preparedness {
  return {
    hasBaby: false,
    hasPets: false,
    inventory: [],
    medicines: [],
    documents: [],
    contacts: [],
    kitReviewDate: "",
    hygienePlan: "",
    heatPlan: "",
    waterPlan: "",
  };
}

export function emptyOutage(): OutageState {
  return {
    durationHours: DEFAULT_OUTAGE_HOURS,
    failing: ["power"],
    startedAt: "",
    completedPhases: [],
    phoneMah: 0,
    bankMah: 0,
    bankEfficiencyPercent: DEFAULT_BANK_EFFICIENCY_PERCENT,
    phoneDailyUsagePercent: DEFAULT_PHONE_DAILY_USAGE_PERCENT,
  };
}

export function emptyMealSlot(): MealSlot {
  return { name: "", portions: 0, kcal: 0, proteinG: 0 };
}

export function emptyFoodDay(): FoodDay {
  return {
    breakfast: emptyMealSlot(),
    lunch: emptyMealSlot(),
    dinner: emptyMealSlot(),
    snack: emptyMealSlot(),
  };
}

export function emptyFoodPlanner(): FoodPlannerState {
  return { days: Array.from({ length: 7 }, () => emptyFoodDay()) };
}

export function emptyFuel(): FuelState {
  return { appliances: [], storedEnergyWh: null };
}

function emptyWarmRoomChecklist(): Record<WarmRoomChecklistId, boolean> {
  const checklist = {} as Record<WarmRoomChecklistId, boolean>;
  for (const item of WARM_ROOM_CHECKLIST_ITEMS) checklist[item.id] = false;
  return checklist;
}

export function emptyWarmRoomPlanner(): WarmRoomPlanner {
  return {
    room: "",
    reviewDate: "",
    checklist: emptyWarmRoomChecklist(),
  };
}

export function emptyPlan(now: Date = new Date()): EmergencyPlan {
  return {
    version: PLAN_VERSION,
    schemaVersion: SCHEMA_VERSION,
    householdSize: DEFAULT_HOUSEHOLD_SIZE,
    durationDays: DEFAULT_DURATION,
    drinkingWaterLitres: 0,
    washingWaterLitres: 0,
    foodPortions: 0,
    checklist: emptyChecklist(),
    reviewDate: "",
    familyPlan: { ...EMPTY_FAMILY_PLAN },
    preparedness: emptyPreparedness(),
    outage: emptyOutage(),
    foodPlanner: emptyFoodPlanner(),
    fuel: emptyFuel(),
    warmRoom: emptyWarmRoomPlanner(),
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

/** A non-negative integer that can be "unknown" (null) — distinct from 0. */
function cleanNullableInt(value: unknown, max: number): number | null {
  if (value == null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(0, Math.floor(value)));
}

function isPlanDuration(value: unknown): value is PlanDuration {
  return value === 3 || value === 7;
}

function isInventoryCategory(value: unknown): value is InventoryCategory {
  return typeof value === "string" && (INVENTORY_CATEGORIES as readonly string[]).includes(value);
}

function isOptionalGroup(value: unknown): value is OptionalGroup {
  return value === "" || value === "baby" || value === "pets";
}

function isMedicineKind(value: unknown): value is MedicineKind {
  return value === "prescription" || value === "overTheCounter";
}

function isOutageResource(value: unknown): value is OutageResourceId {
  return typeof value === "string" && (OUTAGE_RESOURCE_IDS as readonly string[]).includes(value);
}

function isOutagePhase(value: unknown): value is OutagePhaseKey {
  return value === "hour" || value === "day" || value === "threeDays";
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function cleanText(value: unknown, maxLength = 120): string {
  if (typeof value !== "string") return "";
  return value.slice(0, maxLength).trim();
}

function cleanLongText(value: unknown, maxLength = 500): string {
  if (typeof value !== "string") return "";
  return value.slice(0, maxLength).trim();
}

function cleanOptionalTs(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return ISO_TS_RE.test(value) ? value : null;
}

function cleanIsoDate(value: unknown): string {
  return typeof value === "string" && ISO_DATE_RE.test(value) ? value : "";
}

function cleanId(value: unknown, fallback: string): string {
  const text = cleanText(value, 64);
  return text === "" ? fallback : text;
}

function cleanInventoryItem(raw: Record<string, unknown>, index: number): InventoryItem {
  return {
    id: cleanId(raw.id, `item-${index}`),
    name: cleanText(raw.name),
    category: isInventoryCategory(raw.category) ? raw.category : "other",
    quantity: cleanNullableInt(raw.quantity, MAX_PORTIONS),
    perPerson: cleanNullableInt(raw.perPerson, 1000),
    unit: cleanText(raw.unit, 24),
    reviewDate: cleanIsoDate(raw.reviewDate),
    optional: isOptionalGroup(raw.optional) ? raw.optional : "",
  };
}

function cleanMedicineItem(raw: Record<string, unknown>, index: number): MedicineItem {
  return {
    id: cleanId(raw.id, `med-${index}`),
    name: cleanText(raw.name),
    kind: isMedicineKind(raw.kind) ? raw.kind : "overTheCounter",
    amount: cleanNullableInt(raw.amount, MAX_PORTIONS),
    unit: cleanText(raw.unit, 24),
    note: cleanLongText(raw.note, 200),
  };
}

function cleanDocumentItem(raw: Record<string, unknown>, index: number): DocumentItem {
  return {
    id: cleanId(raw.id, `doc-${index}`),
    name: cleanText(raw.name),
    location: cleanText(raw.location),
    haveCopy: raw.haveCopy === true,
  };
}

function cleanContactItem(raw: Record<string, unknown>, index: number): ContactItem {
  return {
    id: cleanId(raw.id, `contact-${index}`),
    name: cleanText(raw.name),
    role: cleanText(raw.role),
    phone: cleanText(raw.phone, 40),
    note: cleanLongText(raw.note, 200),
  };
}

function cleanList(
  value: unknown,
  max: number,
  clean: (raw: Record<string, unknown>, index: number) => unknown,
): unknown[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, max).map((entry, index) => {
    if (entry == null || typeof entry !== "object") return clean({}, index);
    return clean(entry as Record<string, unknown>, index);
  });
}

function cleanPreparedness(raw: Record<string, unknown>): Preparedness {
  const inventory = cleanList(raw.inventory, 200, cleanInventoryItem) as InventoryItem[];
  const medicines = cleanList(raw.medicines, 100, cleanMedicineItem) as MedicineItem[];
  const documents = cleanList(raw.documents, 100, cleanDocumentItem) as DocumentItem[];
  const contacts = cleanList(raw.contacts, 100, cleanContactItem) as ContactItem[];
  return {
    hasBaby: raw.hasBaby === true,
    hasPets: raw.hasPets === true,
    inventory,
    medicines,
    documents,
    contacts,
    kitReviewDate: cleanIsoDate(raw.kitReviewDate),
    hygienePlan: cleanLongText(raw.hygienePlan),
    heatPlan: cleanLongText(raw.heatPlan),
    waterPlan: cleanLongText(raw.waterPlan),
  };
}

function cleanOutage(raw: Record<string, unknown>): OutageState {
  const base = emptyOutage();
  const failing = Array.isArray(raw.failing)
    ? (raw.failing.filter(isOutageResource) as OutageResourceId[])
    : [];
  const completedPhases = Array.isArray(raw.completedPhases)
    ? (raw.completedPhases.filter(isOutagePhase) as OutagePhaseKey[])
    : [];
  return {
    durationHours: clampInteger(raw.durationHours, 6, 168, base.durationHours),
    failing: failing.length > 0 ? failing : ["power"],
    startedAt: cleanOptionalTs(raw.startedAt) ?? "",
    completedPhases: Array.from(new Set(completedPhases)),
    phoneMah: clampInteger(raw.phoneMah, 0, 1_000_000, 0),
    bankMah: clampInteger(raw.bankMah, 0, 1_000_000, 0),
    bankEfficiencyPercent: clampInteger(raw.bankEfficiencyPercent, 1, 100, base.bankEfficiencyPercent),
    phoneDailyUsagePercent: clampInteger(raw.phoneDailyUsagePercent, 1, 100, base.phoneDailyUsagePercent),
  };
}

function cleanMealSlot(raw: Record<string, unknown>): MealSlot {
  return {
    name: cleanText(raw.name),
    portions: clampInteger(raw.portions, 0, 100_000, 0),
    kcal: clampInteger(raw.kcal, 0, 100_000, 0),
    proteinG: clampInteger(raw.proteinG, 0, 100_000, 0),
  };
}

function cleanFoodPlanner(raw: Record<string, unknown>): FoodPlannerState {
  const daysRaw = Array.isArray(raw.days) ? raw.days.slice(0, 7) : [];
  const days: FoodDay[] = Array.from({ length: 7 }, () => emptyFoodDay());
  daysRaw.forEach((entry, index) => {
    if (entry == null || typeof entry !== "object") return;
    const record = entry as Record<string, unknown>;
    for (const key of MEAL_SLOT_KEYS) {
      const slot = record[key];
      days[index][key] =
        slot != null && typeof slot === "object"
          ? cleanMealSlot(slot as Record<string, unknown>)
          : emptyMealSlot();
    }
  });
  return { days };
}

function cleanFuelAppliance(raw: Record<string, unknown>, index: number): FuelAppliance {
  return {
    id: cleanId(raw.id, `appliance-${index}`),
    name: cleanText(raw.name),
    watts: cleanNullableInt(raw.watts, 100_000),
    minutesPerUse: clampInteger(raw.minutesPerUse, 0, 1440, 0),
    usesPerDay: clampInteger(raw.usesPerDay, 0, 100, 1),
  };
}

function cleanFuel(raw: Record<string, unknown>): FuelState {
  const appliances = cleanList(raw.appliances, 50, cleanFuelAppliance) as FuelAppliance[];
  return {
    appliances,
    storedEnergyWh: cleanNullableInt(raw.storedEnergyWh, 10_000_000),
  };
}

function cleanWarmRoomPlanner(raw: Record<string, unknown>): WarmRoomPlanner {
  const checklist = emptyWarmRoomChecklist();
  const rawChecklist = raw.checklist;
  if (rawChecklist != null && typeof rawChecklist === "object") {
    for (const item of WARM_ROOM_CHECKLIST_ITEMS) {
      const value = (rawChecklist as Record<string, unknown>)[item.id];
      checklist[item.id] = value === true;
    }
  }
  return {
    room: cleanText(raw.room, 120),
    reviewDate: cleanIsoDate(raw.reviewDate),
    checklist,
  };
}

/**
 * Turns anything (localStorage, a v1 or v2 shape, a hand-edited object) back
 * into a valid current EmergencyPlan. This is also the in-place migration:
 * every field an older plan didn't have is defaulted in here, so an existing
 * record keeps all its values and gains empty new sections. Never throws: an
 * unreadable value yields a fresh plan.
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

  const rawPreparedness =
    record.preparedness != null && typeof record.preparedness === "object"
      ? (record.preparedness as Record<string, unknown>)
      : {};
  const rawOutage =
    record.outage != null && typeof record.outage === "object"
      ? (record.outage as Record<string, unknown>)
      : {};
  const rawFoodPlanner =
    record.foodPlanner != null && typeof record.foodPlanner === "object"
      ? (record.foodPlanner as Record<string, unknown>)
      : {};
  const rawFuel =
    record.fuel != null && typeof record.fuel === "object"
      ? (record.fuel as Record<string, unknown>)
      : {};
  const rawWarmRoom =
    record.warmRoom != null && typeof record.warmRoom === "object"
      ? (record.warmRoom as Record<string, unknown>)
      : {};

  return {
    version: PLAN_VERSION,
    schemaVersion: SCHEMA_VERSION,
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
    preparedness: cleanPreparedness(rawPreparedness),
    outage: cleanOutage(rawOutage),
    foodPlanner: cleanFoodPlanner(rawFoodPlanner),
    fuel: cleanFuel(rawFuel),
    warmRoom: cleanWarmRoomPlanner(rawWarmRoom),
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

/** A short, collision-resistant-enough id for newly added list entries. */
export function makeId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}`;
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
  const { preparedness, outage, foodPlanner, fuel, warmRoom } = plan;
  return JSON.stringify({
    householdSize: plan.householdSize,
    durationDays: plan.durationDays,
    drinkingWaterLitres: plan.drinkingWaterLitres,
    washingWaterLitres: plan.washingWaterLitres,
    foodPortions: plan.foodPortions,
    checklistIds,
    reviewDate: plan.reviewDate,
    familyPlan: plan.familyPlan,
    preparedness,
    outage,
    foodPlanner,
    fuel,
    warmRoom,
  });
}
