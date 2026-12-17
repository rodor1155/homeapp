import { beforeEach, describe, expect, it, vi } from "vitest";

/* When a verified App Store purchase entitles a household, the endpoint must
   expire any open Stripe checkout for that household so the same household
   cannot also pay on the web. This is wired after the entitlement is recorded
   and must never turn a good purchase into an error. */

const HOUSEHOLD_ID = "0b5c1a52-7d7e-4a52-9c3e-6b1f2f0c9a11";
const MONTHLY = "co.rodor.homeapp.household.monthly";

const expireOpenCheckoutSessionsForHousehold = vi.fn();
vi.mock("@/lib/billing", () => ({
  expireOpenCheckoutSessionsForHousehold: (...args: unknown[]) =>
    expireOpenCheckoutSessionsForHousehold(...args),
}));

const getUser = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createClient: async () => ({ auth: { getUser } }),
}));

const membershipOrder = vi.fn();
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ order: membershipOrder }),
      }),
    }),
  }),
}));

const findAppStoreSubscription = vi.fn();
const applySubscriptionEvent = vi.fn();
vi.mock("@/lib/appstore/subscriptions", () => ({
  AppStoreSubscriptionClaimConflict: class extends Error {},
  findAppStoreSubscription: (...args: unknown[]) =>
    findAppStoreSubscription(...args),
  applySubscriptionEvent: (...args: unknown[]) => applySubscriptionEvent(...args),
}));

const resolveHouseholdForTransaction = vi.fn();
vi.mock("@/lib/appstore/claim-household", () => ({
  resolveHouseholdForTransaction: (...args: unknown[]) =>
    resolveHouseholdForTransaction(...args),
}));

const verifyTransaction = vi.fn();
vi.mock("@/lib/appstore/verify", () => ({
  AppStoreVerificationError: class extends Error {},
  verifyTransaction: (...args: unknown[]) => verifyTransaction(...args),
}));

import { POST } from "@/app/api/appstore/transactions/route";
import { transactionPayload } from "./fixtures";

function entitledRow(originalTransactionId: string) {
  return {
    original_transaction_id: originalTransactionId,
    household_id: HOUSEHOLD_ID,
    product_id: MONTHLY,
    environment: "Sandbox",
    status: "active",
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    grace_period_expires_at: null,
    revoked_at: null,
    auto_renew: true,
    last_transaction_id: originalTransactionId,
    app_account_token: HOUSEHOLD_ID,
    last_notification_type: null,
    last_notification_subtype: null,
    last_event_at: new Date().toISOString(),
    submitted_by: null,
  };
}

function post(signedTransactions: string[]) {
  return POST(
    new Request("https://homeapp.test/api/appstore/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signedTransactions }),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({
    data: { user: { id: "user-1", email: "a@example.com" } },
  });
  membershipOrder.mockResolvedValue({
    data: [{ household_id: HOUSEHOLD_ID, created_at: "2026-01-01" }],
    error: null,
  });
  findAppStoreSubscription.mockResolvedValue(null);
  resolveHouseholdForTransaction.mockResolvedValue({
    ok: true,
    householdId: HOUSEHOLD_ID,
  });
  expireOpenCheckoutSessionsForHousehold.mockResolvedValue(undefined);
});

describe("POST /api/appstore/transactions — expire Stripe checkout on Apple entitlement", () => {
  it("expires open Stripe checkout once a household becomes entitled", async () => {
    verifyTransaction.mockResolvedValue({
      payload: transactionPayload(),
      environment: "Sandbox",
    });
    applySubscriptionEvent.mockResolvedValue({
      row: entitledRow("2000000000000001"),
      applied: true,
    });

    const response = await post(["jws1"]);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.entitled).toBe(true);
    expect(body.productId).toBe(MONTHLY);
    expect(expireOpenCheckoutSessionsForHousehold).toHaveBeenCalledWith(
      HOUSEHOLD_ID
    );
  });

  it("does not expire Stripe checkout when the transaction is not entitled", async () => {
    verifyTransaction.mockResolvedValue({
      payload: transactionPayload(),
      environment: "Sandbox",
    });
    applySubscriptionEvent.mockResolvedValue({
      row: { ...entitledRow("2000000000000001"), revoked_at: new Date().toISOString() },
      applied: true,
    });

    const response = await post(["jws1"]);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.entitled).toBe(false);
    expect(expireOpenCheckoutSessionsForHousehold).not.toHaveBeenCalled();
  });

  it("expires each entitled household once, even across duplicate transactions", async () => {
    verifyTransaction
      .mockResolvedValueOnce({
        payload: transactionPayload({ transactionId: "t1", originalTransactionId: "orig-1" }),
        environment: "Sandbox",
      })
      .mockResolvedValueOnce({
        payload: transactionPayload({ transactionId: "t2", originalTransactionId: "orig-2" }),
        environment: "Sandbox",
      });
    applySubscriptionEvent
      .mockResolvedValueOnce({ row: entitledRow("orig-1"), applied: true })
      .mockResolvedValueOnce({ row: entitledRow("orig-2"), applied: true });

    const response = await post(["jws1", "jws2"]);
    expect(response.status).toBe(200);
    expect(expireOpenCheckoutSessionsForHousehold).toHaveBeenCalledTimes(1);
    expect(expireOpenCheckoutSessionsForHousehold).toHaveBeenCalledWith(
      HOUSEHOLD_ID
    );
  });
});
