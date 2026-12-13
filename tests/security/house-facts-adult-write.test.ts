import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = fileURLToPath(
  new URL(
    "../../supabase/migrations/20261213170000_house_facts_adult_write.sql",
    import.meta.url
  )
);

const MIGRATION = readFileSync(MIGRATION_PATH, "utf8");

const SQL = MIGRATION.replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase();

const migrationsDir = fileURLToPath(
  new URL("../../supabase/migrations/", import.meta.url)
);

const WRITE_POLICIES = [
  "house_facts_insert",
  "house_facts_update",
  "house_facts_delete",
] as const;

describe("migration 20261213170000_house_facts_adult_write", () => {
  it("sorts after private.is_household_adult and Ask Home core", async () => {
    const SELF = "20261213170000_house_facts_adult_write.sql";
    const mustRunAfter = [
      "20261212000000_ask_home_core.sql",
      "20261213150000_teen_ask_home_person_scope.sql",
    ];
    const { readdirSync } = await import("node:fs");
    const files = readdirSync(migrationsDir).sort();
    expect(files).toContain(SELF);
    for (const earlier of mustRunAfter) {
      expect(files).toContain(earlier);
      expect(SELF.localeCompare(earlier)).toBeGreaterThan(0);
    }
  });

  it("does not use DROP statements", () => {
    const withoutComments = MIGRATION.replace(/--[^\n]*/g, "");
    expect(withoutComments).not.toMatch(/\bdrop\b/i);
  });

  it("does not change house_facts_select (teens keep read on household + global defaults)", () => {
    expect(SQL).not.toContain("alter policy house_facts_select");
    const core = readFileSync(
      `${migrationsDir}/20261212000000_ask_home_core.sql`,
      "utf8"
    );
    expect(core).toContain("create policy house_facts_select");
    expect(core).toContain("household_id is null");
    expect(core).toContain("private.is_household_member(household_id)");
  });

  it("requires household_id for writes and private.is_household_adult on INSERT/UPDATE/DELETE", () => {
    for (const policy of WRITE_POLICIES) {
      expect(SQL).toContain(`alter policy ${policy} on public.house_facts`);
    }
    for (const policy of WRITE_POLICIES) {
      const chunk = SQL.slice(
        SQL.indexOf(`alter policy ${policy}`),
        SQL.indexOf(`alter policy`, SQL.indexOf(`alter policy ${policy}`) + 1)
      );
      expect(chunk, policy).toContain("household_id is not null");
      expect(chunk, policy).toContain("private.is_household_adult(household_id)");
      expect(chunk, policy).not.toContain("is_household_member");
    }
  });

  it("matches write policy names from Ask Home core migration", () => {
    const core = readFileSync(
      `${migrationsDir}/20261212000000_ask_home_core.sql`,
      "utf8"
    );
    for (const policy of WRITE_POLICIES) {
      expect(core).toContain(`policy ${policy}`);
    }
  });
});