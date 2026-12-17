import { describe, expect, it } from "vitest";
import { emptyPreparedness, type InventoryItem } from "@/lib/emergency-plan";
import {
  itemTarget,
  shoppingList,
  shoppingListText,
  starterInventory,
} from "@/lib/emergency-inventory";

function item(overrides: Partial<InventoryItem>): InventoryItem {
  return {
    id: "i1",
    name: "Bottled water",
    category: "water",
    quantity: null,
    perPerson: 3,
    unit: "litres",
    reviewDate: "",
    optional: "",
    ...overrides,
  };
}

describe("starterInventory", () => {
  it("returns a sensible scaled starter kit with unique ids", () => {
    const items = starterInventory();
    expect(items.length).toBeGreaterThan(10);
    const ids = items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(items.some((i) => i.category === "water")).toBe(true);
    expect(items.some((i) => i.category === "food")).toBe(true);
    expect(items.every((i) => i.quantity === null)).toBe(true);
  });
});

describe("itemTarget", () => {
  it("scales per-person targets and returns null for unscaled items", () => {
    expect(itemTarget(item({ perPerson: 3 }), 4)).toBe(12);
    expect(itemTarget(item({ perPerson: null }), 4)).toBeNull();
  });
});

describe("shoppingList", () => {
  it("reports a gap between target and on-hand", () => {
    const prep = {
      ...emptyPreparedness(),
      inventory: [item({ quantity: 4, perPerson: 3 })], // target 6 for 2 people
    };
    const entries = shoppingList(prep, 2);
    expect(entries).toHaveLength(1);
    expect(entries[0].gap).toBe(2);
    expect(entries[0].target).toBe(6);
  });

  it("reports zero gap when covered", () => {
    const prep = {
      ...emptyPreparedness(),
      inventory: [item({ quantity: 8, perPerson: 3 })],
    };
    expect(shoppingList(prep, 2)[0].gap).toBe(0);
  });

  it("flags unknown quantity for a check rather than a number", () => {
    const prep = {
      ...emptyPreparedness(),
      inventory: [item({ quantity: null, perPerson: 3 })],
    };
    expect(shoppingList(prep, 2)[0].gap).toBeNull();
  });

  it("hides baby and pet items unless the household has them", () => {
    const prep = {
      ...emptyPreparedness(),
      hasBaby: false,
      hasPets: false,
      inventory: [
        item({ id: "b1", name: "Nappies", optional: "baby" }),
        item({ id: "p1", name: "Pet food", optional: "pets" }),
        item({ id: "w1", name: "Water", optional: "" }),
      ],
    };
    const entries = shoppingList(prep, 2);
    expect(entries.map((e) => e.itemId)).toEqual(["w1"]);

    const withBabyPets = shoppingList({ ...prep, hasBaby: true, hasPets: true }, 2);
    expect(withBabyPets.map((e) => e.itemId)).toEqual(["b1", "p1", "w1"]);
  });

  it("skips unscaled items from the auto gap list", () => {
    const prep = {
      ...emptyPreparedness(),
      inventory: [item({ perPerson: null })],
    };
    expect(shoppingList(prep, 2)).toHaveLength(0);
  });
});

describe("shoppingListText", () => {
  it("renders buy, check and covered lines", () => {
    const text = shoppingListText([
      { itemId: "a", name: "Water", unit: "litres", have: 2, target: 6, gap: 4 },
      { itemId: "b", name: "Tins", unit: "tins", have: 5, target: 5, gap: 0 },
      { itemId: "c", name: "Batteries", unit: "packs", have: null, target: 2, gap: null },
    ]);
    expect(text).toContain("Buy 4 litres of Water");
    expect(text).toContain("Have enough: Tins");
    expect(text).toContain("Check what you have: Batteries");
  });
});
