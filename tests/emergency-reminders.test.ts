import { describe, expect, it } from "vitest";
import { emptyPlan, type EmergencyPlan } from "@/lib/emergency-plan";
import {
  buildMaintenanceIcs,
  buildMaintenanceReminders,
} from "@/lib/emergency-reminders";

function planWithReminders(): EmergencyPlan {
  return {
    ...emptyPlan(new Date("2026-12-17T09:00:00Z")),
    reviewDate: "2027-06-17",
    preparedness: {
      ...emptyPlan().preparedness,
      kitReviewDate: "2027-03-01",
      inventory: [
        { id: "a", name: "Torch batteries", category: "light", quantity: 2, perPerson: null, unit: "packs", reviewDate: "2027-01-15", optional: "" },
        { id: "b", name: "Tinned meals", category: "food", quantity: 12, perPerson: null, unit: "portions", reviewDate: "2027-01-15", optional: "" },
        { id: "c", name: "First aid kit", category: "firstAid", quantity: 1, perPerson: null, unit: "kits", reviewDate: "2027-09-30", optional: "" },
        { id: "d", name: "Blankets", category: "heat", quantity: 4, perPerson: null, unit: "blankets", reviewDate: "", optional: "" },
      ],
    },
  };
}

describe("buildMaintenanceReminders", () => {
  it("returns nothing for an empty plan", () => {
    expect(buildMaintenanceReminders(emptyPlan())).toEqual([]);
  });

  it("collects plan review, kit review and distinct supply expiry dates", () => {
    const reminders = buildMaintenanceReminders(planWithReminders());
    const byDate = reminders.map((r) => [r.date, r.title]);

    // 2027-01-15 is grouped into a single supplies reminder, not two.
    expect(byDate).toEqual([
      ["2027-01-15", "Check expiry dates on stored supplies"],
      ["2027-03-01", "Review your emergency kit"],
      ["2027-06-17", "Review your emergency plan"],
      ["2027-09-30", "Check expiry dates on stored supplies"],
    ]);
  });

  it("skips unset or malformed dates", () => {
    const plan = planWithReminders();
    plan.preparedness.inventory.push({
      ...plan.preparedness.inventory[0],
      id: "e",
      reviewDate: "not-a-date",
    });
    const reminders = buildMaintenanceReminders(plan);
    expect(reminders.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date))).toBe(true);
    expect(reminders).toHaveLength(4);
  });

  it("generates deterministic, stable UIDs", () => {
    const first = buildMaintenanceReminders(planWithReminders());
    const second = buildMaintenanceReminders(planWithReminders());
    expect(first.map((r) => r.uid)).toEqual(second.map((r) => r.uid));

    const uids = first.map((r) => r.uid);
    expect(new Set(uids).size).toBe(uids.length);
    for (const uid of uids) {
      expect(uid).toMatch(/^[0-9a-f]{8}@hearth\.app$/);
    }
  });
});

describe("buildMaintenanceIcs", () => {
  it("produces a valid VCALENDAR with all-day VEVENTs", () => {
    const ics = buildMaintenanceIcs(planWithReminders(), new Date("2026-12-17T09:00:00Z"));
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
    expect(ics).toContain("VERSION:2.0");
    expect(ics).toContain("PRODID:-//Hearth//Emergency reminders//EN");
    expect(ics).toContain("DTSTART;VALUE=DATE:20270617");
    expect(ics).toContain("DTSTAMP:20261217T090000Z");
    expect(ics).toContain("SUMMARY:Review your emergency plan");
    expect(ics).toContain("SUMMARY:Review your emergency kit");
    expect(ics).toContain("SUMMARY:Check expiry dates on stored supplies");
    // Four events, each opened and closed once.
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(4);
    expect(ics.match(/END:VEVENT/g)).toHaveLength(4);
  });

  it("emits no VEVENTs when there are no reminders", () => {
    const ics = buildMaintenanceIcs(emptyPlan());
    expect(ics).not.toContain("BEGIN:VEVENT");
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("END:VCALENDAR");
  });

  it("is privacy-safe: no item, medicine or contact names and no notes", () => {
    const ics = buildMaintenanceIcs(planWithReminders());
    expect(ics).not.toContain("Torch batteries");
    expect(ics).not.toContain("Tinned meals");
    expect(ics).not.toContain("First aid kit");
    expect(ics).not.toContain("Blankets");
    expect(ics).not.toContain("note");
  });
});
