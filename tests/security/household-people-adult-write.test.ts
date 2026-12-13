import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = fileURLToPath(
  new URL(
    "../../supabase/migrations/20261213220000_household_people_adult_write.sql",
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
  "household_people_insert",
  "household_people_update",
  "household_people_delete",
] as const;

describe("migration 20261213220000_household_people_adult_write", () => {
  it("sorts after private.is_household_adult and original household_people policies", async () => {
    const SELF = "20261213220000_household_people_adult_write.sql";
    const mustRunAfter = [
      "20260911180000_household_people_schools_events.sql",
      "20261213150000_teen_ask_home_person_scope.sql",
      "20261213210000_account_deletion_definer_search_path.sql",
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

  it("does not change household_people_select (teens keep read)", () => {
    expect(SQL).not.toContain("alter policy household_people_select");
    const original = readFileSync(
      `${migrationsDir}/20260911180000_household_people_schools_events.sql`,
      "utf8"
    );
    expect(original).toContain("create policy household_people_select");
    expect(original).toContain("private.is_household_member(household_id)");
  });

  it("requires private.is_household_adult on INSERT/UPDATE/DELETE", () => {
    for (const policy of WRITE_POLICIES) {
      expect(SQL).toContain(`alter policy ${policy} on public.household_people`);
    }
    for (const policy of WRITE_POLICIES) {
      const start = SQL.indexOf(`alter policy ${policy}`);
      const next = SQL.indexOf("alter policy", start + 1);
      const chunk = next > start ? SQL.slice(start, next) : SQL.slice(start);
      expect(chunk, policy).toContain("private.is_household_adult(household_id)");
      expect(chunk, policy).not.toContain("is_household_member");
    }
  });

  it("matches write policy names from household_people_schools_events", () => {
    const original = readFileSync(
      `${migrationsDir}/20260911180000_household_people_schools_events.sql`,
      "utf8"
    );
    for (const policy of WRITE_POLICIES) {
      expect(original).toContain(`policy ${policy}`);
    }
  });

  it("adds partial unique index on (household_id, user_id) where user_id is not null", () => {
    expect(SQL).toContain(
      "create unique index if not exists household_people_household_user_id_unique"
    );
    expect(SQL).toContain("on public.household_people (household_id, user_id)");
    expect(SQL).toContain("where user_id is not null");
  });
});