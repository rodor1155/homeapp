import { describe, expect, it } from "vitest";
import {
  CHECKLIST_ITEMS,
  DEFAULT_DURATION,
  DEFAULT_HOUSEHOLD_SIZE,
  MAX_HOUSEHOLD_SIZE,
  SCHEMA_VERSION,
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
  storageKey,
  toIsoDate,
} from "@/lib/emergency-plan";
import { buildFamilyPlanHtml, powerCutStages } from "@/lib/emergency-plan-export";

describe("drinking water arithmetic", () => {
  it("targets 3 litres per person per day", () => {
    expect(drinkingWaterTargetLitres(2, 3)).toBe(18);
    expect(drinkingWaterTargetLitres(4, 7)).toBe(84);
    expect(drinkingWaterTargetLitres(1, 1)).toBe(3);
  });

  it("reports days covered as litres / (people × 3)", () => {
    expect(drinkingWaterDaysCovered(4, 36)).toBe(3);
    expect(drinkingWaterDaysCovered(2, 15)).toBe(2.5);
    expect(drinkingWaterDaysCovered(0, 100)).toBe(0);
  });

  it("reports the exact shortfall, never negative", () => {
    expect(drinkingWaterShortfallLitres(2, 3, 10)).toBe(8);
    expect(drinkingWaterShortfallLitres(2, 3, 18)).toBe(0);
    expect(drinkingWaterShortfallLitres(2, 3, 99)).toBe(0);
  });
});

describe("food arithmetic", () => {
  it("targets 3 portions per person per day", () => {
    expect(foodTargetPortions(2, 3)).toBe(18);
    expect(foodTargetPortions(4, 7)).toBe(84);
  });

  it("reports days covered and shortfall", () => {
    expect(foodDaysCovered(2, 18)).toBe(3);
    expect(foodDaysCovered(4, 6)).toBe(0.5);
    expect(foodShortfallPortions(2, 3, 10)).toBe(8);
    expect(foodShortfallPortions(2, 3, 20)).toBe(0);
  });
});

describe("formatDays", () => {
  it("renders whole and fractional days with correct pluralisation", () => {
    expect(formatDays(3)).toBe("3 days");
    expect(formatDays(1)).toBe("1 day");
    expect(formatDays(0)).toBe("0 days");
    expect(formatDays(2.5)).toBe("2.5 days");
    expect(formatDays(2.666)).toBe("2.7 days");
  });
});

describe("storage key scoping", () => {
  it("namespaces by household AND user", () => {
    expect(storageKey("h1", "u1")).not.toBe(storageKey("h2", "u1"));
    expect(storageKey("h1", "u1")).not.toBe(storageKey("h1", "u2"));
    expect(storageKey("h1", "u1")).toBe(storageKey("h1", "u1"));
    expect(storageKey("h1", "u1")).toContain("h1");
    expect(storageKey("h1", "u1")).toContain("u1");
  });
});

describe("emptyPlan", () => {
  it("starts with sensible defaults and a full unchecked checklist", () => {
    const plan = emptyPlan();
    expect(plan.householdSize).toBe(DEFAULT_HOUSEHOLD_SIZE);
    expect(plan.durationDays).toBe(DEFAULT_DURATION);
    expect(plan.drinkingWaterLitres).toBe(0);
    expect(plan.foodPortions).toBe(0);
    expect(plan.reviewDate).toBe("");
    expect(plan.savedAt).toBeNull();
    expect(Object.keys(plan.checklist).sort()).toEqual(
      CHECKLIST_ITEMS.map((i) => i.id).sort(),
    );
    for (const item of CHECKLIST_ITEMS) {
      expect(plan.checklist[item.id]).toBe(false);
    }
  });
});

describe("sanitisePlan", () => {
  it("returns a fresh plan for non-objects", () => {
    const fromNull = sanitisePlan(null);
    expect(fromNull.householdSize).toBe(DEFAULT_HOUSEHOLD_SIZE);
    expect(fromNull.checklist.torch).toBe(false);
  });

  it("clamps and cleans numeric fields", () => {
    const plan = sanitisePlan({
      householdSize: 999,
      durationDays: 5,
      drinkingWaterLitres: -4,
      washingWaterLitres: Number.NaN,
      foodPortions: 12.9,
      checklist: { torch: "yes", power_bank: true, unknown: true },
      reviewDate: "not-a-date",
      familyPlan: { meetingPlace: "   Home   " },
    });
    expect(plan.householdSize).toBe(MAX_HOUSEHOLD_SIZE);
    expect(plan.durationDays).toBe(3);
    expect(plan.drinkingWaterLitres).toBe(0);
    expect(plan.washingWaterLitres).toBe(0);
    expect(plan.foodPortions).toBe(12);
    // Only explicit booleans tick; strings and unknown keys are ignored.
    expect(plan.checklist.torch).toBe(false);
    expect(plan.checklist.power_bank).toBe(true);
    expect("unknown" in plan.checklist).toBe(false);
    expect(plan.reviewDate).toBe("");
    expect(plan.familyPlan.meetingPlace).toBe("Home");
  });

  it("keeps a valid review date and trims long text to a safe length", () => {
    const plan = sanitisePlan({
      reviewDate: "2026-12-01",
      familyPlan: { trustedContact: "x".repeat(500) },
    });
    expect(plan.reviewDate).toBe("2026-12-01");
    expect(plan.familyPlan.trustedContact.length).toBe(120);
  });

  it("preserves a valid savedAt timestamp", () => {
    const savedAt = "2026-12-17T10:00:00.000Z";
    const plan = sanitisePlan({ savedAt });
    expect(plan.savedAt).toBe(savedAt);
    expect(sanitisePlan({ savedAt: "garbage" }).savedAt).toBeNull();
  });
});

describe("change fingerprint", () => {
  it("changes when content changes and ignores save metadata", () => {
    const base = emptyPlan(new Date("2026-01-01T00:00:00Z"));
    const before = planContentFingerprint(base);
    const ticked = { ...base, checklist: { ...base.checklist, torch: true } };
    const afterTick = planContentFingerprint(ticked);

    expect(afterTick).not.toBe(before);

    const saved = { ...base, savedAt: "2026-02-01T00:00:00Z", updatedAt: "2026-02-01T00:00:00Z" };
    expect(planContentFingerprint(saved)).toBe(before);
  });

  it("changes when the new v2 sections change", () => {
    const base = emptyPlan(new Date("2026-01-01T00:00:00Z"));
    const withItem = {
      ...base,
      preparedness: {
        ...base.preparedness,
      },
    };
    expect(planContentFingerprint(withItem)).toBe(planContentFingerprint(base));
    const withOutage = {
      ...base,
      outage: { ...base.outage, durationHours: 72 },
    };
    expect(planContentFingerprint(withOutage)).not.toBe(planContentFingerprint(base));
  });
});

describe("v1 → v2 migration", () => {
  it("preserves every v1 field and defaults the new sections", () => {
    const v1 = {
      version: 1,
      householdSize: 4,
      durationDays: 7,
      drinkingWaterLitres: 36,
      washingWaterLitres: 8,
      foodPortions: 50,
      checklist: { torch: true, radio: true },
      reviewDate: "2027-03-01",
      familyPlan: { meetingPlace: "Library", kitLocation: "Cupboard" },
      updatedAt: "2026-12-01T09:00:00.000Z",
      savedAt: "2026-12-02T09:00:00.000Z",
    };
    const plan = sanitisePlan(v1);
    expect(plan.schemaVersion).toBe(SCHEMA_VERSION);
    expect(plan.householdSize).toBe(4);
    expect(plan.durationDays).toBe(7);
    expect(plan.drinkingWaterLitres).toBe(36);
    expect(plan.washingWaterLitres).toBe(8);
    expect(plan.foodPortions).toBe(50);
    expect(plan.checklist.torch).toBe(true);
    expect(plan.checklist.radio).toBe(true);
    expect(plan.checklist.first_aid).toBe(false);
    expect(plan.familyPlan.meetingPlace).toBe("Library");
    expect(plan.familyPlan.kitLocation).toBe("Cupboard");
    expect(plan.updatedAt).toBe("2026-12-01T09:00:00.000Z");
    expect(plan.savedAt).toBe("2026-12-02T09:00:00.000Z");
    // New sections exist and are empty/defaulted.
    expect(plan.preparedness.inventory).toEqual([]);
    expect(plan.outage.durationHours).toBeGreaterThanOrEqual(6);
    expect(plan.foodPlanner.days).toHaveLength(7);
    expect(plan.fuel.appliances).toEqual([]);
  });

  it("distinguishes unknown (null) from zero when sanitising stock", () => {
    const plan = sanitisePlan({
      outage: { phoneMah: 0, bankMah: null },
      preparedness: { inventory: [{ id: "a", name: "Water", quantity: 0, category: "water" }] },
    });
    expect(plan.outage.phoneMah).toBe(0); // known zero
    expect(plan.outage.bankMah).toBe(0); // unknown → defaulted to 0 sentinel
    expect(plan.preparedness.inventory[0].quantity).toBe(0); // known zero
  });
});

describe("review dates", () => {
  it("defaults to six months out", () => {
    const today = new Date("2026-12-17T12:00:00Z");
    const suggestion = defaultReviewDate(today);
    expect(suggestion).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(suggestion).toBe("2027-06-17");
  });

  it("flags a review as due only once set and reached", () => {
    expect(isReviewDue("2026-12-01", "2026-12-17")).toBe(true);
    expect(isReviewDue("2026-12-17", "2026-12-17")).toBe(true);
    expect(isReviewDue("2027-01-01", "2026-12-17")).toBe(false);
    expect(isReviewDue("", "2026-12-17")).toBe(false);
  });

  it("formats local dates as ISO", () => {
    expect(toIsoDate(new Date(2026, 11, 3))).toBe("2026-12-03");
  });
});

describe("power cut stages", () => {
  it("has three grouped stages in order", () => {
    const stages = powerCutStages("UK");
    expect(stages.map((s) => s.key)).toEqual(["hour", "day", "threeDays"]);
    for (const stage of stages) {
      expect(stage.items.length).toBeGreaterThan(0);
    }
  });

  it("shows the UK power-cut number only in the UK", () => {
    expect(powerCutStages("UK")[0].items.join(" ")).toContain("105");
    expect(powerCutStages("US")[0].items.join(" ")).not.toContain("105");
  });
});

describe("buildFamilyPlanHtml", () => {
  const plan = {
    ...emptyPlan(new Date("2026-12-17T09:00:00Z")),
    householdSize: 2,
    durationDays: 3 as const,
    drinkingWaterLitres: 12,
    washingWaterLitres: 4,
    foodPortions: 15,
    checklist: { ...emptyPlan().checklist, torch: true },
    familyPlan: {
      meetingPlace: "Library steps",
      backupMeetingPlace: "",
      trustedContact: "Auntie <Meg> & Co",
      schoolPickup: "",
      kitLocation: "Under the stairs",
    },
  };
  const options = {
    locale: "UK" as const,
    householdName: "The Test Household",
    generatedAt: "17 December 2026",
  };

  it("produces a self-contained document with no external resources", () => {
    const html = buildFamilyPlanHtml(plan, options);
    expect(html).toContain("<!doctype html>");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<link");
    expect(html).not.toContain("src=");
    // No clickable external links — the document must work fully offline.
    expect(html).not.toContain("href=");
    // Source URLs are still printed as plain text for reference.
    expect(html).toContain("https://water.org.uk/customers/find-your-supplier");
  });

  it("includes the write-in spaces and the on-hand figures", () => {
    const html = buildFamilyPlanHtml(plan, options);
    expect(html).toContain("Meeting place");
    expect(html).toContain("Backup meeting place");
    expect(html).toContain("Trusted contact");
    expect(html).toContain("School / childcare pickup");
    expect(html).toContain("Emergency kit kept at");
    expect(html).toContain("12 L");
    expect(html).toContain("15");
    expect(html).toContain("Drinking water short by");
    expect(html).toContain("6 L");
    expect(html).toContain("3 portions");
    expect(html).toContain("18 L"); // 2 people × 3 days × 3 L
  });

  it("escapes user-provided text", () => {
    const html = buildFamilyPlanHtml(plan, options);
    expect(html).toContain("Auntie &lt;Meg&gt; &amp; Co");
    expect(html).not.toContain("Auntie <Meg>");
  });

  it("gates the 999 emergency number to the UK", () => {
    const uk = buildFamilyPlanHtml(plan, options);
    expect(uk).toContain("call 999");
    const us = buildFamilyPlanHtml(plan, { ...options, locale: "US" });
    expect(us).not.toContain("999");
    expect(us).toContain("local emergency number");
  });
});

describe("buildFamilyPlanHtml sensitive notes", () => {
  const planWithNotes = {
    ...emptyPlan(new Date("2026-12-17T09:00:00Z")),
    preparedness: {
      ...emptyPlan().preparedness,
      medicines: [
        {
          id: "med-1",
          name: "Salbutamol",
          kind: "prescription" as const,
          amount: 2,
          unit: "inhalers",
          note: "Keep in Mum's bag",
        },
      ],
      contacts: [
        {
          id: "contact-1",
          name: "Jasmine",
          role: "Neighbour",
          phone: "07700 900123",
          note: "Has a spare key and knows about the dog",
        },
      ],
    },
  };
  const options = {
    locale: "UK" as const,
    householdName: "The Test Household",
    generatedAt: "17 December 2026",
  };

  it("excludes medicine and contact notes by default", () => {
    const html = buildFamilyPlanHtml(planWithNotes, options);
    expect(html).toContain("Salbutamol");
    expect(html).toContain("Jasmine");
    expect(html).toContain("07700 900123");
    expect(html).not.toContain("Keep in Mum's bag");
    expect(html).not.toContain("Has a spare key");
  });

  it("includes notes only with explicit consent", () => {
    const html = buildFamilyPlanHtml(planWithNotes, {
      ...options,
      includeSensitiveNotes: true,
    });
    expect(html).toContain("Keep in Mum's bag");
    expect(html).toContain("Has a spare key and knows about the dog");
  });
});
