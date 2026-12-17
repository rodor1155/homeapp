import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/stripe/checkout/route";

const MIGRATION_PATH = fileURLToPath(
  new URL(
    "../../supabase/migrations/20261213160000_teen_role_restrictions.sql",
    import.meta.url
  )
);

const MIGRATION = readFileSync(MIGRATION_PATH, "utf8");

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

const TIGHTENED_POLICIES: { policy: string; table: string; sourceMigration: string }[] =
  [
    {
      policy: "household_invites_select",
      table: "household_invites",
      sourceMigration: "20260908111017_harden_security_definer_helpers.sql",
    },
    {
      policy: "household_invites_update",
      table: "household_invites",
      sourceMigration: "20260908111017_harden_security_definer_helpers.sql",
    },
    {
      policy: "household_invites_delete",
      table: "household_invites",
      sourceMigration: "20260908111017_harden_security_definer_helpers.sql",
    },
    {
      policy: "person_kid_links_select",
      table: "person_kid_links",
      sourceMigration: "20260926160000_person_kid_links.sql",
    },
    {
      policy: "person_kid_links_insert",
      table: "person_kid_links",
      sourceMigration: "20260926160000_person_kid_links.sql",
    },
    {
      policy: "person_kid_links_update",
      table: "person_kid_links",
      sourceMigration: "20260926160000_person_kid_links.sql",
    },
    {
      policy: "person_kid_links_delete",
      table: "person_kid_links",
      sourceMigration: "20260926160000_person_kid_links.sql",
    },
    {
      policy: "household_calendar_feeds_select",
      table: "household_calendar_feeds",
      sourceMigration: "20260926120000_household_calendar_feed.sql",
    },
    {
      policy: "household_calendar_feeds_insert",
      table: "household_calendar_feeds",
      sourceMigration: "20260926120000_household_calendar_feed.sql",
    },
    {
      policy: "household_calendar_feeds_update",
      table: "household_calendar_feeds",
      sourceMigration: "20260926120000_household_calendar_feed.sql",
    },
    {
      policy: "household_calendar_feeds_delete",
      table: "household_calendar_feeds",
      sourceMigration: "20260926120000_household_calendar_feed.sql",
    },
    {
      policy: "households_update",
      table: "households",
      sourceMigration: "20260908111017_harden_security_definer_helpers.sql",
    },
    {
      policy: "household_events_delete",
      table: "household_events",
      sourceMigration: "20260911180000_household_people_schools_events.sql",
    },
  ];

const migrationsDir = fileURLToPath(
  new URL("../../supabase/migrations/", import.meta.url)
);

describe("migration 20261213160000_teen_role_restrictions", () => {
  it("sorts after private.is_household_adult (teen Ask Home scope)", async () => {
    const SELF = "20261213160000_teen_role_restrictions.sql";
    const mustRunAfter = "20261213150000_teen_ask_home_person_scope.sql";
    const { readdirSync } = await import("node:fs");
    const files = readdirSync(migrationsDir).sort();
    expect(files).toContain(SELF);
    expect(files).toContain(mustRunAfter);
    expect(SELF.localeCompare(mustRunAfter)).toBeGreaterThan(0);
  });

  it("does not use DROP statements", () => {
    const withoutComments = MIGRATION.replace(/--[^\n]*/g, "");
    expect(withoutComments).not.toMatch(/\bdrop\b/i);
  });

  it("does not alter INSERT policies removed by paywall_gated_inserts", () => {
    expect(SQL).not.toContain("alter policy household_invites_insert");
    expect(SQL).not.toContain("alter policy household_events_insert");
  });

  it("repoints each sensitive policy to private.is_household_adult", () => {
    for (const { policy, table } of TIGHTENED_POLICIES) {
      expect(
        SQL,
        `missing alter for ${policy}`
      ).toContain(`alter policy ${policy} on public.${table}`);
    }
    expect(SQL.match(/private\.is_household_adult/g)?.length).toBeGreaterThanOrEqual(
      TIGHTENED_POLICIES.length
    );
    expect(SQL).not.toContain("is_household_member");
  });

  it("matches policy names created in earlier migrations", () => {
    for (const { policy, sourceMigration } of TIGHTENED_POLICIES) {
      const earlier = readFileSync(`${migrationsDir}/${sourceMigration}`, "utf8");
      expect(earlier, sourceMigration).toContain(`policy ${policy}`);
    }
  });

  it("requires adults in create_household_invite", () => {
    const fn = functionSql("public.create_household_invite");
    expect(fn).toContain("private.is_household_adult(p_household_id)");
    expect(fn).not.toContain("from public.household_members m");
  });
});

const householdId = "hh_teen_restrictions";
const userId = "user_teen_restrictions";
const priceMonthly = "price_gbp_monthly_teen";

const loadHouseholdContext = vi.fn();
const queryActiveMembership = vi.fn();
const loadSubscription = vi.fn();
const createStripeClient = vi.fn();

vi.mock("@/lib/household", () => ({
  loadHouseholdContext: (...args: unknown[]) => loadHouseholdContext(...args),
  queryActiveMembership: (...args: unknown[]) => queryActiveMembership(...args),
}));

vi.mock("@/lib/billing", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/billing")>();
  return {
    ...actual,
    isStripeConfigured: () => true,
    priceIdFor: () => priceMonthly,
    planKeyFor: () => "gbp_monthly",
    returnUrl: (path: string) => `https://homeapp.test${path}`,
    loadSubscription: (...args: unknown[]) => loadSubscription(...args),
    createStripeClient: (...args: unknown[]) => createStripeClient(...args),
    findPayingStripeSubscription: vi.fn().mockResolvedValue(null),
    findCheckoutSessionsForPrice: vi
      .fn()
      .mockResolvedValue({ open: null, latest: null }),
    hasAnyStripeSubscription: vi.fn().mockResolvedValue(false),
    saveSubscription: vi.fn().mockResolvedValue({ error: null, applied: true }),
  };
});

vi.mock("@/lib/appstore/subscriptions", () => ({
  loadActiveAppStoreSubscription: vi.fn().mockResolvedValue(null),
  hasAnyAppStoreSubscription: vi.fn().mockResolvedValue(false),
}));

function postCheckout() {
  return POST(
    new Request("https://homeapp.test/api/stripe/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ interval: "monthly" }),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("STRIPE_PRICE_GBP_MONTHLY", priceMonthly);
  loadHouseholdContext.mockResolvedValue({
    supabase: {},
    user: { id: userId, email: "adult@example.com" },
    household: { id: householdId, name: "Test", locale: "UK" },
  });
  loadSubscription.mockResolvedValue(null);
});

describe("POST /api/stripe/checkout owner role gate", () => {
  it("returns 403 for teen membership", async () => {
    queryActiveMembership.mockResolvedValue({
      data: { household_id: householdId, role: "teen" },
      error: null,
    });

    const response = await postCheckout();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Only the household owner can manage billing.",
    });
    expect(createStripeClient).not.toHaveBeenCalled();
  });

  it("returns 403 for member (non-owner) membership", async () => {
    queryActiveMembership.mockResolvedValue({
      data: { household_id: householdId, role: "member" },
      error: null,
    });

    const response = await postCheckout();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Only the household owner can manage billing.",
    });
    expect(createStripeClient).not.toHaveBeenCalled();
  });

  it("allows checkout for the household owner", async () => {
    queryActiveMembership.mockResolvedValue({
      data: { household_id: householdId, role: "owner" },
      error: null,
    });
    const checkoutSessionsCreate = vi
      .fn()
      .mockResolvedValue({ url: "https://checkout.stripe.com/ok" });
    createStripeClient.mockReturnValue({
      customers: {
        create: vi.fn().mockResolvedValue({ id: "cus_adult" }),
      },
      checkout: { sessions: { create: checkoutSessionsCreate } },
    });

    const response = await postCheckout();
    expect(response.status).toBe(200);
    expect(checkoutSessionsCreate).toHaveBeenCalled();
  });
});