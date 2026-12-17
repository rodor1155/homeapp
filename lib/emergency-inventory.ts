/*
 * Hearth — preparedness inventory.
 *
 * Pure helpers for the household inventory: a starter list scaled by household
 * size, the per-item quantity-gap shopping list (with export), and formatting
 * for the printable plan. No network, no DOM — unit-testable in Node.
 */

import {
  type InventoryItem,
  type OptionalGroup,
  type Preparedness,
} from "@/lib/emergency-plan";

export const INVENTORY_CATEGORY_LABELS: Record<InventoryItem["category"], string> = {
  water: "Water",
  food: "Food",
  heat: "Heat & warmth",
  light: "Light",
  power: "Power",
  hygiene: "Hygiene",
  firstAid: "First aid",
  communications: "Communications",
  documents: "Documents",
  other: "Other",
};

export const OPTIONAL_GROUP_LABELS: Record<OptionalGroup, string> = {
  "": "Everyone",
  baby: "Baby",
  pets: "Pets",
};

type StarterSeed = Omit<InventoryItem, "id" | "quantity" | "reviewDate" | "optional"> & {
  optional?: OptionalGroup;
};

/** A sensible UK starter kit, scaled per person where relevant. */
const STARTER_ITEMS: StarterSeed[] = [
  { name: "Bottled drinking water", category: "water", perPerson: 9, unit: "litres" },
  { name: "Water for washing and cooking", category: "water", perPerson: 6, unit: "litres" },
  { name: "Tinned or dried ready meals", category: "food", perPerson: 9, unit: "portions" },
  { name: "Breakfast cereal or porridge", category: "food", perPerson: 7, unit: "portions" },
  { name: "Long-life milk", category: "food", perPerson: 2, unit: "litres" },
  { name: "Blankets", category: "heat", perPerson: 1, unit: "blankets" },
  { name: "Torch", category: "light", perPerson: null, unit: "torches" },
  { name: "Spare batteries", category: "light", perPerson: null, unit: "packs" },
  { name: "Power bank", category: "power", perPerson: null, unit: "banks" },
  { name: "Toilet paper", category: "hygiene", perPerson: null, unit: "rolls" },
  { name: "Hand sanitiser", category: "hygiene", perPerson: null, unit: "bottles" },
  { name: "Soap", category: "hygiene", perPerson: null, unit: "bars" },
  { name: "First aid kit", category: "firstAid", perPerson: null, unit: "kits" },
  { name: "Battery or wind-up radio", category: "communications", perPerson: null, unit: "radios" },
  { name: "Copies of important documents", category: "documents", perPerson: null, unit: "sets" },
];

export function starterInventory(): InventoryItem[] {
  return STARTER_ITEMS.map((seed, index) => ({
    id: `starter-${index + 1}`,
    quantity: null,
    perPerson: seed.perPerson,
    unit: seed.unit,
    name: seed.name,
    category: seed.category,
    reviewDate: "",
    optional: seed.optional ?? "",
  }));
}

/** Target quantity for an item: per-person × household size, or null. */
export function itemTarget(item: InventoryItem, householdSize: number): number | null {
  if (item.perPerson == null) return null;
  return item.perPerson * householdSize;
}

export type ShoppingEntry = {
  itemId: string;
  name: string;
  unit: string;
  have: number | null;
  target: number | null;
  /** Quantity to buy. null = "check what you have" (unknown). */
  gap: number | null;
};

/**
 * The per-item quantity-gap shopping list. Items with a known target and known
 * on-hand quantity report a gap (0 = have enough). Items never checked (unknown
 * quantity) are flagged for a check rather than a number. Baby/pet items only
 * appear when the household has them.
 */
export function shoppingList(
  preparedness: Preparedness,
  householdSize: number,
): ShoppingEntry[] {
  const relevant = preparedness.inventory.filter((item) => {
    if (item.optional === "baby") return preparedness.hasBaby;
    if (item.optional === "pets") return preparedness.hasPets;
    return true;
  });

  const entries: ShoppingEntry[] = [];
  for (const item of relevant) {
    if (!item.name) continue;
    const target = itemTarget(item, householdSize);
    if (target == null) continue; // not person-scaled, no auto gap
    const gap = item.quantity == null ? null : Math.max(0, target - item.quantity);
    entries.push({
      itemId: item.id,
      name: item.name,
      unit: item.unit,
      have: item.quantity,
      target,
      gap,
    });
  }
  return entries;
}

/** Human-readable shopping list for export/print. */
export function shoppingListText(entries: ShoppingEntry[]): string {
  const lines = entries.map((entry) => {
    if (entry.gap == null) {
      return `Check what you have: ${entry.name} (aim for ${entry.target} ${entry.unit})`;
    }
    if (entry.gap === 0) {
      return `Have enough: ${entry.name}`;
    }
    return `Buy ${entry.gap} ${entry.unit} of ${entry.name}`;
  });
  return lines.join("\n");
}
