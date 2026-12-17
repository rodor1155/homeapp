/*
 * Hearth — outage simulator.
 *
 * Pure, client-safe arithmetic for the "Outage simulator" in the Emergency
 * feature. Models four services that can fail at once — power, water, comms
 * (phone/network) and supply (shops) — and works out, from what you already
 * store, how long each backup lasts, the shortfall against the outage, and the
 * first resource to run out (the limiting one). It also owns the phone /
 * power-bank battery calculator.
 *
 * Everything here is an estimate for planning, not a guarantee: real usage
 * varies by appliance, signal strength and temperature.
 */

import {
  DEFAULT_BANK_EFFICIENCY_PERCENT,
  DRINKING_WATER_LITRES_PER_PERSON_DAY,
  FOOD_PORTIONS_PER_PERSON_DAY,
  type OutageResourceId,
} from "@/lib/emergency-plan";

/** Nominal lithium-ion cell voltage, used to turn mAh into watt-hours. */
export const NOMINAL_CELL_VOLTS = 3.7;

/** A phone battery + power bank, expressed in the units people actually see. */
export type BatteryInput = {
  phoneMah: number; // 0 = unknown
  bankMah: number; // 0 = unknown
  bankEfficiencyPercent: number;
  phoneDailyUsagePercent: number; // 1..100
};

export type BatteryResult = {
  phoneWh: number | null;
  bankUsableWh: number | null;
  /** Full phone charges the bank provides. */
  fullCharges: number | null;
  /** How long the phone stays alive (own battery + bank), in days. */
  phoneAliveDays: number | null;
  phoneAliveHours: number | null;
};

export function mahToWh(mah: number): number {
  return (mah * NOMINAL_CELL_VOLTS) / 1000;
}

export function batteryCalculations(input: BatteryInput): BatteryResult {
  const eff = clampPercent(input.bankEfficiencyPercent, DEFAULT_BANK_EFFICIENCY_PERCENT);
  const dailyUsage = clampPercent(input.phoneDailyUsagePercent, 100);

  const phoneMah = input.phoneMah > 0 ? input.phoneMah : 0;
  const bankMah = input.bankMah > 0 ? input.bankMah : 0;

  const phoneWh = phoneMah > 0 ? mahToWh(phoneMah) : null;
  const bankUsableWh = bankMah > 0 ? mahToWh(bankMah) * (eff / 100) : null;

  let fullCharges: number | null = null;
  if (bankUsableWh != null && phoneWh != null && phoneWh > 0) {
    fullCharges = bankUsableWh / phoneWh;
  }

  // A fully-charged phone lasts `100 / dailyUsage` days. The bank adds one
  // "day's worth" of charge per full charge it can provide.
  let phoneAliveDays: number | null = null;
  if (phoneWh != null) {
    const daysPerCharge = 100 / dailyUsage;
    const charges = fullCharges ?? 0;
    phoneAliveDays = daysPerCharge * (1 + charges);
  }

  return {
    phoneWh,
    bankUsableWh,
    fullCharges,
    phoneAliveDays,
    phoneAliveHours: phoneAliveDays == null ? null : phoneAliveDays * 24,
  };
}

function clampPercent(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(100, value);
}

/* ------------------------------------------------------------------ */
/* The four services and their backups                                 */
/* ------------------------------------------------------------------ */

export const RESOURCE_LABELS: Record<OutageResourceId, string> = {
  power: "Power",
  water: "Water",
  comms: "Phone / network",
  supply: "Food supply",
};

export const RESOURCE_UNITS: Record<OutageResourceId, string> = {
  power: "charges",
  water: "litres",
  comms: "hours",
  supply: "portions",
};

/** Next actions when this resource is the first to run out. */
export const LIMITING_ACTIONS: Record<OutageResourceId, string[]> = {
  power: [
    "Charge the power bank at every opportunity while you still can.",
    "Stretch it: switch the phone to low-power mode and dim the screen.",
    "Turn off unused devices and only charge what you really need.",
  ],
  water: [
    "Use drinking water for drinking — keep the extra water for washing and cooking.",
    "Check the hot-water tank and any outdoor taps for extra water.",
    "If the tap water is still safe, fill clean containers now.",
  ],
  comms: [
    "Set up a time to check messages so the battery lasts longer.",
    "Text rather than call — texts use less power and get through more often.",
    "Keep a battery or wind-up radio for news without the phone.",
  ],
  supply: [
    "Eat food that needs no cooking or heating first.",
    "Check the cupboards — tins and dried food last far longer than you think.",
    "Ask neighbours to share supplies, and share what you have in return.",
  ],
};

export type ResourceCoverage = {
  id: OutageResourceId;
  label: string;
  unit: string;
  /** Amount on hand, or null when unknown. */
  stored: number | null;
  /** Amount needed for the whole outage, or null when unknown. */
  needed: number | null;
  /** Shortfall = needed − stored (0 when covered), null when unknown. */
  shortfall: number | null;
  /** Hours this backup lasts, or null when unknown. */
  hoursCovered: number | null;
  covered: boolean;
  unknown: boolean;
};

export type OutageParams = {
  householdSize: number;
  durationHours: number;
  failing: OutageResourceId[];
  drinkingWaterLitres: number;
  foodPortions: number;
  battery: BatteryInput;
};

export type OutageResult = {
  durationHours: number;
  resources: ResourceCoverage[];
  failing: OutageResourceId[];
  /** First failing, known resource to run out — or null when all are covered. */
  limiting: OutageResourceId | null;
  /** Failing resources whose stored amount is unknown. */
  unknown: OutageResourceId[];
};

function clampHours(value: number): number {
  if (!Number.isFinite(value)) return 24;
  return Math.min(168, Math.max(6, Math.round(value)));
}

/** Water target for an outage, in litres: 3 L per person per day. */
export function outageWaterTargetLitres(size: number, hours: number): number {
  return (size * DRINKING_WATER_LITRES_PER_PERSON_DAY * hours) / 24;
}

/** Food target for an outage, in portions: 3 portions per person per day. */
export function outageFoodTargetPortions(size: number, hours: number): number {
  return (size * FOOD_PORTIONS_PER_PERSON_DAY * hours) / 24;
}

/**
 * Runs the simulator. Water and food read straight from the plan; power and
 * comms come from the phone/power-bank calculator. A stored amount of null is
 * "unknown" (not checked yet) and is treated separately from a known zero.
 */
export function simulateOutage(params: OutageParams): OutageResult {
  const durationHours = clampHours(params.durationHours);
  const size = Math.max(1, Math.round(params.householdSize || 1));
  const failing = Array.from(new Set(params.failing));
  const battery = batteryCalculations(params.battery);

  // power: how many full phone charges the bank provides vs. one per person/day.
  const powerStored = battery.fullCharges;
  const powerNeeded = (size * durationHours) / 24;
  const powerHours = powerStored == null ? null : (powerStored * 24) / size;

  // water: stored litres vs. 3 L/person/day.
  const waterStored = params.drinkingWaterLitres;
  const waterNeeded = outageWaterTargetLitres(size, durationHours);
  const waterHours =
    size > 0 ? (waterStored / (size * DRINKING_WATER_LITRES_PER_PERSON_DAY)) * 24 : null;

  // comms: how long the phone stays alive vs. the outage length.
  const commsStored = battery.phoneAliveHours;
  const commsNeeded = durationHours;
  const commsHours = battery.phoneAliveHours;

  // supply: stored portions vs. 3 portions/person/day.
  const supplyStored = params.foodPortions;
  const supplyNeeded = outageFoodTargetPortions(size, durationHours);
  const supplyHours =
    size > 0 ? (supplyStored / (size * FOOD_PORTIONS_PER_PERSON_DAY)) * 24 : null;

  const resources: ResourceCoverage[] = [
    makeCoverage("power", powerStored, powerNeeded, powerHours),
    makeCoverage("water", waterStored, waterNeeded, waterHours),
    makeCoverage("comms", commsStored, commsNeeded, commsHours),
    makeCoverage("supply", supplyStored, supplyNeeded, supplyHours),
  ];

  const failingSet = new Set(failing);
  const failingKnown = resources.filter(
    (r) => failingSet.has(r.id) && !r.unknown && r.hoursCovered != null,
  );
  const unknown = resources
    .filter((r) => failingSet.has(r.id) && r.unknown)
    .map((r) => r.id);

  let limiting: OutageResourceId | null = null;
  if (failingKnown.length > 0) {
    const first = failingKnown.reduce((a, b) =>
      (a.hoursCovered ?? Infinity) <= (b.hoursCovered ?? Infinity) ? a : b,
    );
    // Only "limiting" when it actually runs out before the outage ends.
    if ((first.hoursCovered ?? Infinity) < durationHours) limiting = first.id;
  }

  return { durationHours, resources, failing, limiting, unknown };
}

function makeCoverage(
  id: OutageResourceId,
  stored: number | null,
  needed: number | null,
  hoursCovered: number | null,
): ResourceCoverage {
  const unknown = stored == null;
  const shortfall =
    stored == null || needed == null ? null : Math.max(0, needed - stored);
  return {
    id,
    label: RESOURCE_LABELS[id],
    unit: RESOURCE_UNITS[id],
    stored: unknown ? null : roundMaybe(stored),
    needed: needed == null ? null : roundMaybe(needed),
    shortfall: shortfall == null ? null : roundMaybe(shortfall),
    hoursCovered: hoursCovered == null ? null : roundMaybe(hoursCovered),
    covered: shortfall === 0,
    unknown,
  };
}

function roundMaybe(value: number): number {
  const tenths = Math.round(value * 10) / 10;
  return Number.isInteger(tenths) ? tenths : Math.round(value * 100) / 100;
}

/** "12 hours", "2 days" — for outage durations and coverage readouts. */
export function formatHours(hours: number | null): string {
  if (hours == null) return "unknown";
  const rounded = Math.round(hours * 10) / 10;
  if (rounded >= 24 && Number.isInteger(rounded / 24)) {
    const days = rounded / 24;
    return `${days} ${days === 1 ? "day" : "days"}`;
  }
  const label = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${label} ${rounded === 1 ? "hour" : "hours"}`;
}

/* ------------------------------------------------------------------ */
/* Phases + elapsed time                                               */
/* ------------------------------------------------------------------ */

export type OutagePhase = {
  key: "hour" | "day" | "threeDays";
  title: string;
  subtitle: string;
  items: string[];
};

/** The editable phase checklist reuses the "Power cut now" stage data. */
export function elapsedHours(startedAt: string, now: Date = new Date()): number | null {
  if (!startedAt) return null;
  const start = new Date(startedAt);
  if (Number.isNaN(start.getTime())) return null;
  return Math.max(0, (now.getTime() - start.getTime()) / 3_600_000);
}
