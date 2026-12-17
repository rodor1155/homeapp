import { describe, expect, it } from "vitest";
import { emptyPlan, SCHEMA_VERSION, type EmergencyPlan } from "@/lib/emergency-plan";
import { buildBackup, validateImport } from "@/lib/emergency-backup";

describe("buildBackup", () => {
  it("produces a versioned envelope with a sanitised plan", () => {
    const plan: EmergencyPlan = { ...emptyPlan(), householdSize: 4, drinkingWaterLitres: 36 };
    const text = buildBackup(plan, new Date("2026-12-17T10:00:00Z"));
    const envelope = JSON.parse(text) as Record<string, unknown>;
    expect(envelope.app).toBe("hearth");
    expect(envelope.kind).toBe("hearth-emergency-plan");
    expect(envelope.schemaVersion).toBe(SCHEMA_VERSION);
    expect(envelope.exportedAt).toBe("2026-12-17T10:00:00.000Z");
    expect((envelope.plan as Record<string, unknown>).householdSize).toBe(4);
  });
});

describe("validateImport", () => {
  it("round-trips a backup and keeps the plan intact", () => {
    const plan: EmergencyPlan = {
      ...emptyPlan(),
      householdSize: 5,
      drinkingWaterLitres: 45,
      preparedness: {
        ...emptyPlan().preparedness,
        inventory: [
          { id: "i1", name: "Water", category: "water", quantity: 9, perPerson: 3, unit: "litres", reviewDate: "", optional: "" },
        ],
      },
      warmRoom: {
        ...emptyPlan().warmRoom,
        room: "Living room",
        reviewDate: "2026-12-10",
        checklist: { ...emptyPlan().warmRoom.checklist, layers: true },
      },
    };
    const result = validateImport(buildBackup(plan));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.plan.householdSize).toBe(5);
      expect(result.plan.preparedness.inventory).toHaveLength(1);
      expect(result.plan.warmRoom.room).toBe("Living room");
      expect(result.plan.warmRoom.reviewDate).toBe("2026-12-10");
      expect(result.plan.warmRoom.checklist.layers).toBe(true);
    }
  });

  it("accepts a bare v1 plan object (migrates to current)", () => {
    const v1 = {
      householdSize: 3,
      durationDays: 7,
      drinkingWaterLitres: 30,
      washingWaterLitres: 5,
      foodPortions: 40,
      checklist: { torch: true },
      reviewDate: "2027-01-01",
      familyPlan: { meetingPlace: "Library" },
    };
    const result = validateImport(JSON.stringify(v1));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.plan.householdSize).toBe(3);
      expect(result.plan.familyPlan.meetingPlace).toBe("Library");
      expect(result.plan.schemaVersion).toBe(SCHEMA_VERSION);
      expect(result.plan.preparedness.inventory).toEqual([]);
    }
  });

  it("rejects non-JSON, empty and oversized input", () => {
    expect(validateImport("not json").ok).toBe(false);
    expect(validateImport("").ok).toBe(false);
    expect(validateImport("x".repeat(3_000_000)).ok).toBe(false);
  });

  it("rejects non-object JSON", () => {
    expect(validateImport("[1,2,3]").ok).toBe(false);
    expect(validateImport("null").ok).toBe(false);
    expect(validateImport('"hello"').ok).toBe(false);
  });

  it("never throws on hostile input and never mutates storage", () => {
    const hostile = [
      '{"householdSize": 1e9, "foodPortions": -50}',
      '{"__proto__": {"polluted": true}}',
      '{"preparedness": {"inventory": {"length": 1e9}}}',
      '{"checklist": {"torch": "yes"}}',
    ];
    for (const input of hostile) {
      const result = validateImport(input);
      expect(result.ok).toBe(true); // sanitised, never throws
      if (result.ok) {
        expect(result.plan.householdSize).toBeGreaterThanOrEqual(1);
        expect(result.plan.householdSize).toBeLessThanOrEqual(20);
      }
    }
  });
});
