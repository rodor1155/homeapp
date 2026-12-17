/*
 * Hearth — fuel / energy use calculator.
 *
 * Pure helpers to estimate how much energy each appliance draws and how long a
 * stored energy source (a power bank or leisure battery) can run it. Guidance
 * here is deliberately safety-first: never run a generator, camping stove or
 * barbecue indoors, and never improvise heaters.
 */

import type { FuelAppliance, FuelState } from "@/lib/emergency-plan";

export type ApplianceEnergy = {
  id: string;
  name: string;
  watts: number | null;
  /** Watt-hours used per day. null when the wattage is unknown. */
  whPerDay: number | null;
  /** Hours the stored energy would run this appliance. null when unknown. */
  runHours: number | null;
};

/** Energy used per day = watts × total minutes / 60. */
export function applianceWhPerDay(appliance: FuelAppliance): number | null {
  if (appliance.watts == null || appliance.watts < 0) return null;
  const minutes = Math.max(0, appliance.minutesPerUse) * Math.max(0, appliance.usesPerDay);
  return (appliance.watts * minutes) / 60;
}

export function applianceRunHours(appliance: FuelAppliance, storedEnergyWh: number | null): number | null {
  const whPerDay = applianceWhPerDay(appliance);
  if (storedEnergyWh == null || whPerDay == null || whPerDay === 0) return null;
  return storedEnergyWh / whPerDay;
}

export function fuelBreakdown(fuel: FuelState): ApplianceEnergy[] {
  return fuel.appliances.map((appliance) => ({
    id: appliance.id,
    name: appliance.name,
    watts: appliance.watts,
    whPerDay: applianceWhPerDay(appliance),
    runHours: applianceRunHours(appliance, fuel.storedEnergyWh),
  }));
}

/** Total daily draw across all known appliances, in watt-hours. */
export function fuelTotalWhPerDay(fuel: FuelState): number | null {
  let total = 0;
  let anyKnown = false;
  for (const appliance of fuel.appliances) {
    const wh = applianceWhPerDay(appliance);
    if (wh != null) {
      anyKnown = true;
      total += wh;
    }
  }
  return anyKnown ? total : null;
}

/** Safety guidance shown alongside the fuel calculator. */
export const FUEL_SAFETY_NOTES = [
  "Never run a generator, camping stove or barbecue indoors — they produce deadly carbon monoxide.",
  "Only use a camping stove or barbecue outside, away from doors and windows.",
  "Do not improvise heaters or burn anything indoors for warmth.",
  "Keep fuel and batteries away from children and out of direct heat.",
];

/** No-cook meal ideas for when you cannot use a cooker. */
export const NO_COOK_IDEAS = [
  "Cereal or porridge pots with long-life milk",
  "Tinned fish with crackers or bread",
  "Beans or soup eaten cold straight from the tin",
  "Peanut butter or cheese sandwiches",
  "Dried fruit, nuts and energy bars",
  "Instant noodles made with water from a flask",
];
