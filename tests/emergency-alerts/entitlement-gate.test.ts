import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getEntitlements } from "@/lib/billing";
import { isFullServiceEntitled } from "@/lib/emergency-alerts/entitlement";

/* The full-service gate must fail closed for every non-paying state the real
   `getEntitlements` can report. These exercise the real billing provider (not
   a mock of it) so the mapping — expired / cancelled-past-term / missing /
   read-error / unconfigured -> blocked — is tested, not assumed. */

const HOUSEHOLD = "5b0e1f0a-6c62-4b0c-9a55-0d6f0f5f7a11";
const EMAIL = "someone@example.com";

/** `subscriptions` read: return a row, null, or an error from the DB. */
const subscriptionRead = vi.fn();
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => subscriptionRead() }),
      }),
      // Not used by getEntitlements, present so the shape is complete.
      insert: async () => ({ error: null }),
      upsert: async () => ({ error: null }),
    }),
  }),
}));

const appStoreRead = vi.fn();
vi.mock("@/lib/appstore/subscriptions", () => ({
  loadActiveAppStoreSubscription: async (householdId: string) =>
    appStoreRead(householdId),
}));

function activeStripe() {
  return {
    household_id: HOUSEHOLD,
    status: "active",
    current_period_end: "2099-01-01T00:00:00Z",
    cancel_at_period_end: false,
  };
}

describe("getEntitlements -> isFullServiceEntitled", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubEnv("APPSTORE_APP_APPLE_ID", "6700000000");
    vi.stubEnv("REVIEW_DEMO_EMAIL", "");
    subscriptionRead.mockReturnValue({ data: null, error: null });
    appStoreRead.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("allows an active Stripe subscription", async () => {
    subscriptionRead.mockReturnValue({ data: activeStripe(), error: null });
    const entitlements = await getEntitlements(HOUSEHOLD, { userEmail: EMAIL });
    expect(entitlements).toMatchObject({ plan: "paid", source: "stripe" });
    expect(isFullServiceEntitled(entitlements)).toBe(true);
  });

  it("blocks a Stripe row whose period has already ended", async () => {
    subscriptionRead.mockReturnValue({
      data: { ...activeStripe(), current_period_end: "2020-01-01T00:00:00Z" },
      error: null,
    });
    const entitlements = await getEntitlements(HOUSEHOLD, { userEmail: EMAIL });
    expect(entitlements).toMatchObject({ plan: "free", source: "none" });
    expect(isFullServiceEntitled(entitlements)).toBe(false);
  });

  it("blocks a cancelled Stripe subscription (no longer in term)", async () => {
    subscriptionRead.mockReturnValue({
      data: { ...activeStripe(), status: "canceled", current_period_end: "2020-01-01T00:00:00Z" },
      error: null,
    });
    const entitlements = await getEntitlements(HOUSEHOLD, { userEmail: EMAIL });
    expect(entitlements).toMatchObject({ plan: "free", source: "none" });
    expect(isFullServiceEntitled(entitlements)).toBe(false);
  });

  it("blocks a household with no subscription row at all", async () => {
    subscriptionRead.mockReturnValue({ data: null, error: null });
    const entitlements = await getEntitlements(HOUSEHOLD, { userEmail: EMAIL });
    expect(entitlements).toMatchObject({ plan: "free", source: "none" });
    expect(isFullServiceEntitled(entitlements)).toBe(false);
  });

  it("blocks a subscription read failure", async () => {
    subscriptionRead.mockReturnValue({
      data: null,
      error: { message: "could not read subscriptions" },
    });
    const entitlements = await getEntitlements(HOUSEHOLD, { userEmail: EMAIL });
    expect(entitlements).toMatchObject({ plan: "free", source: "none" });
    expect(isFullServiceEntitled(entitlements)).toBe(false);
  });

  it("blocks unconfigured billing (paid/unconfigured is not full-service)", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    vi.stubEnv("APPSTORE_APP_APPLE_ID", "");
    const entitlements = await getEntitlements(HOUSEHOLD, { userEmail: EMAIL });
    expect(entitlements).toMatchObject({ plan: "paid", source: "unconfigured" });
    expect(isFullServiceEntitled(entitlements)).toBe(false);
  });
});
