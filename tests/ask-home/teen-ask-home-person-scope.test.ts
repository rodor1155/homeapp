import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const MIGRATION = readFileSync(
  fileURLToPath(
    new URL(
      "../../supabase/migrations/20261213150000_teen_ask_home_person_scope.sql",
      import.meta.url
    )
  ),
  "utf8"
);

/** The migration with `--` comments removed, whitespace collapsed, lowercased. */
const SQL = MIGRATION.replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase();

function functionSql(name: string): string {
  const start = SQL.indexOf(`create or replace function ${name}(`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  const open = SQL.indexOf("$$", start);
  const close = SQL.indexOf("$$", open + 2);
  return SQL.slice(start, close + 2);
}

describe("migration 20261213150000_teen_ask_home_person_scope", () => {
  it("sorts after Ask Home core migrations", async () => {
    const SELF = "20261213150000_teen_ask_home_person_scope.sql";
    const mustRunAfter = [
      "20261212000000_ask_home_core.sql",
      "20261212020000_ask_home_kid_request.sql",
    ];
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

  it("does not use DROP statements", () => {
    const withoutComments = MIGRATION.replace(/--[^\n]*/g, "");
    expect(withoutComments).not.toMatch(/\bdrop\b/i);
  });

  it("defines private.is_household_adult for owner/member only", () => {
    const fn = functionSql("private.is_household_adult");
    expect(fn).toContain("security definer");
    expect(fn).toContain("set search_path = ''");
    expect(fn).toContain("m.role in ('owner', 'member')");
    expect(fn).not.toContain("'teen'");
    expect(SQL).toContain(
      "revoke all on function private.is_household_adult(uuid) from public;"
    );
    expect(SQL).toContain(
      "grant execute on function private.is_household_adult(uuid) to authenticated, service_role;"
    );
  });

  it("scopes house_requests_select and house_ledger_entries_select for teens", () => {
    expect(SQL).toContain("alter policy house_requests_select on public.house_requests");
    expect(SQL).toContain(
      "alter policy house_ledger_entries_select on public.house_ledger_entries"
    );
    expect(SQL).toContain("private.is_household_adult(household_id)");
    for (const table of ["house_requests", "house_ledger_entries"]) {
      expect(SQL).toContain(`p.id = ${table}.person_id`);
      expect(SQL).toContain(`p.household_id = ${table}.household_id`);
      expect(SQL).toContain("p.user_id = (select auth.uid())");
    }
  });

  it("binds create_house_request p_person_id to the teen caller", () => {
    const fn = functionSql("public.create_house_request");
    expect(fn).toContain("m.role = 'teen'");
    expect(fn).toContain("if _caller_is_teen and not exists");
    expect(fn).toContain("p.id = p_person_id");
    expect(fn).toContain("p.user_id = _uid");
    expect(fn).toContain("you can''t send a request for that person.");
  });
});