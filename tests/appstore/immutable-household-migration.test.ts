import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("20261213143000_app_store_subscription_immutable_household.sql", () => {
  it("blocks updates that change household_id", () => {
    const sql = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261213143000_app_store_subscription_immutable_household.sql"
      ),
      "utf8"
    );
    expect(sql).toContain("household_id is immutable");
    expect(sql).toMatch(/before update on public\.app_store_subscriptions/i);
  });
});