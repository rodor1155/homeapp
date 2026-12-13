import { describe, expect, it } from "vitest";
import {
  KID_REQUEST_NOTE_MAX,
  KID_REQUEST_SUMMARY_MAX,
  validateKidHouseRequestInput,
} from "@/lib/ask-home";

const baseStart = "2026-12-12T18:00";
const baseBack = "2026-12-12T21:00";

describe("validateKidHouseRequestInput", () => {
  it("rejects go out without back-by time", () => {
    const result = validateKidHouseRequestInput({
      kind: "go_out",
      summary: "Cinema",
      startsAtLocal: baseStart,
      backByLocal: "",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/back-by/i);
    }
  });

  it("rejects money without amount", () => {
    const result = validateKidHouseRequestInput({
      kind: "money",
      summary: "Money",
      startsAtLocal: baseStart,
      amountPounds: "",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/amount/i);
    }
  });

  it("rejects negative and absurd amounts", () => {
    for (const amount of ["-5", "0", "10000"]) {
      const result = validateKidHouseRequestInput({
        kind: "money",
        summary: "Money",
        startsAtLocal: baseStart,
        amountPounds: amount,
      });
      expect(result.ok).toBe(false);
    }
  });

  it("rejects over-length summary and note", () => {
    const long = "x".repeat(KID_REQUEST_SUMMARY_MAX + 1);
    expect(
      validateKidHouseRequestInput({
        kind: "lift",
        summary: long,
        startsAtLocal: baseStart,
      }).ok
    ).toBe(false);

    const note = "n".repeat(KID_REQUEST_NOTE_MAX + 1);
    expect(
      validateKidHouseRequestInput({
        kind: "money",
        summary: "Money",
        startsAtLocal: baseStart,
        amountPounds: "12",
        note,
      }).ok
    ).toBe(false);
  });

  it("rejects unknown kind", () => {
    const result = validateKidHouseRequestInput({
      kind: "pizza",
      summary: "Snack",
      startsAtLocal: baseStart,
    });
    expect(result.ok).toBe(false);
  });

  it("accepts a valid lift ask", () => {
    const result = validateKidHouseRequestInput({
      kind: "lift",
      summary: "Football",
      startsAtLocal: baseStart,
      whereTo: "School",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.kind).toBe("lift");
      expect(result.where_to).toBe("School");
    }
  });

  it("accepts go out with back-by after start", () => {
    const result = validateKidHouseRequestInput({
      kind: "go_out",
      summary: "Park",
      startsAtLocal: baseStart,
      backByLocal: baseBack,
    });
    expect(result.ok).toBe(true);
  });

  it("rejects go out when back-by is not after starts_at", () => {
    const result = validateKidHouseRequestInput({
      kind: "go_out",
      summary: "Park",
      startsAtLocal: baseStart,
      backByLocal: baseStart,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/after you head out/i);
    }
  });
});