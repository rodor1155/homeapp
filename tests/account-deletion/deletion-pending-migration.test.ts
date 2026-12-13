import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const MIGRATION = readFileSync(
  fileURLToPath(
    new URL(
      "../../supabase/migrations/20261213120000_account_deletion_pending.sql",
      import.meta.url
    )
  ),
  "utf8"
);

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

describe("migration 20261213120000_account_deletion_pending", () => {
  it("locks deletion_pending to service_role", () => {
    expect(SQL).toContain("create table public.deletion_pending");
    expect(SQL).toContain(
      "revoke all on public.deletion_pending from public, anon, authenticated"
    );
    expect(SQL).toContain("grant all on public.deletion_pending to service_role");
  });

  it("removes sole memberships inside a locked transaction", () => {
    const fn = functionSql("public.remove_account_deletion_sole_memberships");
    expect(fn).toContain("security definer");
    expect(fn).toContain("for update");
    expect(fn).toContain("member_count <> 1");
    expect(SQL).toContain(
      "grant execute on function public.remove_account_deletion_sole_memberships(uuid, uuid[]) to service_role"
    );
  });

  it("rechecks shared memberships before auth user delete", () => {
    const fn = functionSql("public.recheck_account_deletion_shared_memberships");
    expect(fn).toContain("membership changed during account deletion");
    expect(fn).toContain("count(*) from public.household_members where household_id = hid) < 2");
    expect(SQL).toContain(
      "grant execute on function public.recheck_account_deletion_shared_memberships(uuid, uuid[]) to service_role"
    );
  });
});