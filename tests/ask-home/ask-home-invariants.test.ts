import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  REQUEST_DECISION_NOTE_MAX,
  validateHouseRequestDecisionNote,
  validateKidHouseRequestInput,
} from "@/lib/ask-home";

const MIGRATION = readFileSync(
  fileURLToPath(
    new URL(
      "../../supabase/migrations/20261213190000_ask_home_invariants.sql",
      import.meta.url
    )
  ),
  "utf8"
);

const SQL = MIGRATION.replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase();

describe("migration 20261213190000_ask_home_invariants", () => {
  it("sorts after ask home core", async () => {
    const SELF = "20261213190000_ask_home_invariants.sql";
    const mustRunAfter = ["20261212000000_ask_home_core.sql"];
    const { readdirSync } = await import("node:fs");
    const files = readdirSync(
      fileURLToPath(new URL("../../supabase/migrations/", import.meta.url))
    ).sort();
    expect(files).toContain(SELF);
    for (const earlier of mustRunAfter) {
      expect(files).toContain(earlier);
      expect(SELF.localeCompare(earlier)).toBeGreaterThan(0);
    }
  });

  it("adds partial unique index on ledger request_id", () => {
    expect(SQL).toContain(
      "create unique index if not exists house_ledger_entries_request_id_unique"
    );
    expect(SQL).toContain("on public.house_ledger_entries (request_id)");
    expect(SQL).toContain("where request_id is not null");
  });

  it("replaces ledger amount check with bounded constraint", () => {
    expect(SQL).toContain("house_ledger_entries_amount_bounds");
    expect(SQL).toContain(
      "check (amount_pence <> 0 and abs(amount_pence) <= 100000)"
    );
  });

  it("adds house_requests integrity checks", () => {
    expect(SQL).toContain("house_requests_back_by_after_starts");
    expect(SQL).toContain("back_by is null or back_by > starts_at");
    expect(SQL).toContain("house_requests_summary_len");
    expect(SQL).toContain("char_length(trim(summary)) between 1 and 120");
    expect(SQL).toContain("house_requests_where_to_len");
    expect(SQL).toContain("char_length(where_to) <= 120");
    expect(SQL).toContain("house_requests_note_len");
    expect(SQL).toContain("char_length(note) <= 300");
    expect(SQL).toContain("house_requests_decision_note_len");
    expect(SQL).toContain("char_length(decision_note) <= 300");
  });
});

describe("validateKidHouseRequestInput back-by ordering", () => {
  const starts = "2026-12-12T18:00";

  it("rejects back-by at or before starts_at", () => {
    const sameTime = validateKidHouseRequestInput({
      kind: "go_out",
      summary: "Cinema",
      startsAtLocal: starts,
      backByLocal: starts,
    });
    expect(sameTime.ok).toBe(false);
    if (!sameTime.ok) {
      expect(sameTime.error).toMatch(/after you head out/i);
    }

    const before = validateKidHouseRequestInput({
      kind: "go_out",
      summary: "Cinema",
      startsAtLocal: starts,
      backByLocal: "2026-12-12T17:00",
    });
    expect(before.ok).toBe(false);
  });
});

describe("validateHouseRequestDecisionNote", () => {
  it("accepts empty and trims", () => {
    expect(validateHouseRequestDecisionNote(null)).toEqual({
      ok: true,
      note: null,
    });
    expect(validateHouseRequestDecisionNote("  ok  ")).toEqual({
      ok: true,
      note: "ok",
    });
  });

  it("rejects over-length decision notes", () => {
    const long = "d".repeat(REQUEST_DECISION_NOTE_MAX + 1);
    const result = validateHouseRequestDecisionNote(long);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/too long/i);
    }
  });
});