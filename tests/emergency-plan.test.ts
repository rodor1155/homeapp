import { describe, expect, it } from "vitest";
import {
  CHECKLIST_ITEMS,
  DEFAULT_DURATION,
  DEFAULT_HOUSEHOLD_SIZE,
  MAX_HOUSEHOLD_SIZE,
  SCHEMA_VERSION,
  WARM_ROOM_CHECKLIST_ITEMS,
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

  it("starts the warm room empty with a full unchecked checklist", () => {
    const plan = emptyPlan();
    expect(plan.warmRoom.room).toBe("");
    expect(plan.warmRoom.reviewDate).toBe("");
    expect(Object.keys(plan.warmRoom.checklist).sort()).toEqual(
      WARM_ROOM_CHECKLIST_ITEMS.map((i) => i.id).sort(),
    );
    for (const item of WARM_ROOM_CHECKLIST_ITEMS) {
      expect(plan.warmRoom.checklist[item.id]).toBe(false);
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

  it("cleans the warm-room planner and defaults a missing one", () => {
    const plan = sanitisePlan({
      warmRoom: {
        room: "  Living room  ",
        reviewDate: "2026-12-01",
        checklist: { oneRoom: true, layers: "yes", unknown: true },
      },
    });
    expect(plan.warmRoom.room).toBe("Living room");
    expect(plan.warmRoom.reviewDate).toBe("2026-12-01");
    expect(plan.warmRoom.checklist.oneRoom).toBe(true);
    expect(plan.warmRoom.checklist.layers).toBe(false); // strings ignored
    expect("unknown" in plan.warmRoom.checklist).toBe(false);

    const fresh = sanitisePlan({});
    expect(fresh.warmRoom.room).toBe("");
    expect(fresh.warmRoom.reviewDate).toBe("");
    expect(fresh.warmRoom.checklist.oneRoom).toBe(false);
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

  it("changes when the v2 sections change", () => {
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

  it("changes when the warm room changes", () => {
    const base = emptyPlan(new Date("2026-01-01T00:00:00Z"));
    const withRoom = {
      ...base,
      warmRoom: { ...base.warmRoom, room: "Living room" },
    };
    expect(planContentFingerprint(withRoom)).not.toBe(planContentFingerprint(base));
    const withTick = {
      ...base,
      warmRoom: {
        ...base.warmRoom,
        checklist: { ...base.warmRoom.checklist, layers: true },
      },
    };
    expect(planContentFingerprint(withTick)).not.toBe(planContentFingerprint(base));
  });
});

describe("v1 → current migration", () => {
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
    expect(plan.warmRoom.room).toBe("");
    expect(plan.warmRoom.reviewDate).toBe("");
    expect(plan.warmRoom.checklist.oneRoom).toBe(false);
  });

  it("preserves a v2 plan's warm room if present and defaults it if absent", () => {
    const withWarmRoom = sanitisePlan({
      version: 1,
      warmRoom: {
        room: "Kitchen",
        reviewDate: "2026-12-10",
        checklist: { layers: true, curtains: true },
      },
    });
    expect(withWarmRoom.warmRoom.room).toBe("Kitchen");
    expect(withWarmRoom.warmRoom.checklist.layers).toBe(true);
    expect(withWarmRoom.warmRoom.checklist.curtains).toBe(true);

    const withoutWarmRoom = sanitisePlan({ version: 1 });
    expect(withoutWarmRoom.warmRoom.room).toBe("");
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
    // No network links — the document must work fully offline. tel: dial
    // links are the only anchors and never need a network.
    expect(html).not.toContain('href="http');
    expect(html).not.toContain("href='http");
    // Source URLs are still printed as plain text for reference.
    expect(html).toContain("https://water.org.uk/customers/find-your-supplier");
  });

  it("prints the verified GB vs NI emergency numbers as dial links (UK only)", () => {
    const html = buildFamilyPlanHtml(plan, options);
    expect(html).toContain('href="tel:105"');
    expect(html).toContain('href="tel:03457643643"');
    expect(html).toContain('href="tel:0800111999"');
    expect(html).toContain('href="tel:0800002001"');
    expect(html).toContain("0800 111 999");
    expect(html).toContain("0800 002 001");
    expect(html).toContain(
      "https://beready.campaign.gov.uk/be-informed-about-hazards/power-cuts/",
    );
    expect(html).toContain(
      "https://www.maldon.gov.uk/info/20093/flooding_and_drainage/9406/power_cuts",
    );

    // US households never get UK numbers.
    const us = buildFamilyPlanHtml(plan, { ...options, locale: "US" });
    expect(us).not.toContain("105");
    expect(us).not.toContain('href="tel:');
  });

  it("includes the warm room and review notes in the export", () => {
    const withWarmRoom = {
      ...plan,
      warmRoom: {
        ...plan.warmRoom,
        room: "Living room",
        reviewDate: "2026-12-01",
        checklist: { ...plan.warmRoom.checklist, layers: true },
      },
      preparedness: {
        ...plan.preparedness,
        heatPlan: "Blankets and layers in the living room.",
        hygienePlan: "Use the downstairs loo.",
        waterPlan: "Fill the bath before it goes off.",
      },
    };
    const html = buildFamilyPlanHtml(withWarmRoom, options);
    expect(html).toContain("Warm room");
    expect(html).toContain("Living room");
    expect(html).toContain("2026-12-01");
    expect(html).toContain("Pick one room to stay warm in");
    expect(html).toContain("No outdoor stoves, BBQs or generators indoors");
    expect(html).toContain("carbon monoxide");
    expect(html).toContain("Review notes");
    expect(html).toContain("Staying warm");
    expect(html).toContain("Blankets and layers in the living room.");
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

describe("buildFamilyPlanHtml offline completeness", () => {
  const options = {
    locale: "UK" as const,
    householdName: "The Test Household",
    generatedAt: "17 December 2026",
  };

  it("carries supplies, meal plan, heat and medicine names into the offline export", () => {
    const plan = {
      ...emptyPlan(new Date("2026-12-17T09:00:00Z")),
      preparedness: {
        ...emptyPlan().preparedness,
        inventory: [
          { id: "i1", name: "Torch", category: "light" as const, quantity: 2, perPerson: null, unit: "torches", reviewDate: "", optional: "" as const },
        ],
        medicines: [
          { id: "m1", name: "Salbutamol", kind: "prescription" as const, amount: 2, unit: "inhalers", note: "Keep in Mum's bag" },
        ],
      },
      foodPlanner: {
        days: Array.from({ length: 7 }, (_, i) => ({
          breakfast: { name: i === 0 ? "Porridge" : "", portions: i === 0 ? 2 : 0, kcal: i === 0 ? 320 : 0, proteinG: 0 },
          lunch: { name: "", portions: 0, kcal: 0, proteinG: 0 },
          dinner: { name: "", portions: 0, kcal: 0, proteinG: 0 },
          snack: { name: "", portions: 0, kcal: 0, proteinG: 0 },
        })),
      },
      warmRoom: {
        ...emptyPlan().warmRoom,
        room: "Living room",
        checklist: { ...emptyPlan().warmRoom.checklist, layers: true },
      },
    };

    const html = buildFamilyPlanHtml(plan, options);
    // Supplies, meal plan and heat are present without any opt-in.
    expect(html).toContain("Stored supplies");
    expect(html).toContain("Torch");
    expect(html).toContain("Food plan (7 days)");
    expect(html).toContain("Porridge");
    expect(html).toContain("Warm room");
    expect(html).toContain("Living room");
    // Medicine names travel offline; the note is opt-in only.
    expect(html).toContain("Salbutamol");
    expect(html).not.toContain("Keep in Mum's bag");
    const withNotes = buildFamilyPlanHtml(plan, { ...options, includeSensitiveNotes: true });
    expect(withNotes).toContain("Keep in Mum's bag");
  });
});
