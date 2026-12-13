import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppStoreSubscriptionRow } from "@/lib/appstore/entitlement";
import { loadActiveAppStoreSubscription } from "@/lib/appstore/subscriptions";
import { HOUSEHOLD_ID, MONTHLY } from "./fixtures";

function row(environment: "Sandbox" | "Production"): AppStoreSubscriptionRow {
  return {
    original_transaction_id: `orig-${environment}`,
    household_id: HOUSEHOLD_ID,
    product_id: MONTHLY,
    environment,
    status: "active",
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    grace_period_expires_at: null,
    revoked_at: null,
    auto_renew: true,
    last_transaction_id: "t1",
    app_account_token: HOUSEHOLD_ID,
    last_notification_type: null,
    last_notification_subtype: null,
    last_event_at: new Date().toISOString(),
    submitted_by: null,
  };
}

const fromMock = vi.fn();

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({ from: fromMock }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  fromMock.mockReset();
});

describe("loadActiveAppStoreSubscription — sandbox entitlement isolation", () => {
  it("ignores Sandbox rows after Production billing is configured", async () => {
    vi.stubEnv("APPSTORE_APP_APPLE_ID", "6700000001");
    fromMock.mockReturnValue({
      select: () => ({
        eq: async () => ({
          data: [row("Sandbox")],
          error: null,
        }),
      }),
    });

    expect(await loadActiveAppStoreSubscription(HOUSEHOLD_ID)).toBeNull();
  });

  it("returns Sandbox rows when sandbox entitlements are explicitly enabled", async () => {
    vi.stubEnv("APPSTORE_APP_APPLE_ID", "6700000001");
    vi.stubEnv("APPSTORE_COUNT_SANDBOX_ENTITLEMENTS", "true");
    fromMock.mockReturnValue({
      select: () => ({
        eq: async () => ({
          data: [row("Sandbox")],
          error: null,
        }),
      }),
    });

    const active = await loadActiveAppStoreSubscription(HOUSEHOLD_ID);
    expect(active?.environment).toBe("Sandbox");
  });

  it("returns Production rows after go-live", async () => {
    vi.stubEnv("APPSTORE_APP_APPLE_ID", "6700000001");
    fromMock.mockReturnValue({
      select: () => ({
        eq: async () => ({
          data: [row("Production")],
          error: null,
        }),
      }),
    });

    const active = await loadActiveAppStoreSubscription(HOUSEHOLD_ID);
    expect(active?.environment).toBe("Production");
  });
});