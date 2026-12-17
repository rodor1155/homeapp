import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/stripe/checkout/route";
import {
  CHECKOUT_ALREADY_SUBSCRIBED,
  CHECKOUT_APPLE_COVERED,
} from "@/lib/billing";

const householdId = "hh_test_checkout";
const userId = "user_test_checkout";
const priceMonthly = "price_gbp_monthly_test";

// A fixed instant on a whole UTC minute so the attempt bucket — and therefore
// the idempotency key suffix — is deterministic across assertions.
const FIXED_NOW = new Date("2026-12-17T10:00:00.000Z");
const BUCKET = Math.floor(FIXED_NOW.getTime() / 1000);
const EXPECTED_TRIAL_END = Math.floor(Date.UTC(2027, 0, 17, 10, 0, 0) / 1000);

const loadHouseholdContext = vi.fn();
const queryActiveMembership = vi.fn();
const loadSubscription = vi.fn();
const saveSubscription = vi.fn();
const createStripeClient = vi.fn();
const findPayingStripeSubscription = vi.fn();
const findCheckoutSessionsForPrice = vi.fn();
const hasAnyStripeSubscription = vi.fn();
const patchFromSubscription = vi.fn();
const loadActiveAppStoreSubscription = vi.fn();
const hasAnyAppStoreSubscription = vi.fn();

vi.mock("@/lib/household", () => ({
  loadHouseholdContext: (...args: unknown[]) => loadHouseholdContext(...args),
  queryActiveMembership: (...args: unknown[]) => queryActiveMembership(...args),
}));

vi.mock("@/lib/appstore/subscriptions", () => ({
  loadActiveAppStoreSubscription: (...args: unknown[]) =>
    loadActiveAppStoreSubscription(...args),
  hasAnyAppStoreSubscription: (...args: unknown[]) =>
    hasAnyAppStoreSubscription(...args),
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
    saveSubscription: (...args: unknown[]) => saveSubscription(...args),
    createStripeClient: (...args: unknown[]) => createStripeClient(...args),
    findPayingStripeSubscription: (...args: unknown[]) =>
      findPayingStripeSubscription(...args),
    findCheckoutSessionsForPrice: (...args: unknown[]) =>
      findCheckoutSessionsForPrice(...args),
    hasAnyStripeSubscription: (...args: unknown[]) =>
      hasAnyStripeSubscription(...args),
    patchFromSubscription: (...args: unknown[]) =>
      patchFromSubscription(...args),
  };
});

function postCheckout(body: Record<string, string> = { interval: "monthly" }) {
  return POST(
    new Request("https://homeapp.test/api/stripe/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(FIXED_NOW);
  vi.stubEnv("STRIPE_PRICE_GBP_MONTHLY", priceMonthly);
  loadHouseholdContext.mockResolvedValue({
    supabase: {},
    user: { id: userId, email: "owner@example.com" },
    household: { id: householdId, name: "Test", locale: "UK" },
  });
  queryActiveMembership.mockResolvedValue({
    data: { household_id: householdId, role: "owner" },
    error: null,
  });
  loadSubscription.mockResolvedValue(null);
  saveSubscription.mockResolvedValue({ error: null, applied: true });
  findPayingStripeSubscription.mockResolvedValue(null);
  findCheckoutSessionsForPrice.mockResolvedValue({ open: null, latest: null });
  hasAnyStripeSubscription.mockResolvedValue(false);
  loadActiveAppStoreSubscription.mockResolvedValue(null);
  hasAnyAppStoreSubscription.mockResolvedValue(false);
  patchFromSubscription.mockReturnValue({
    stripe_subscription_id: "sub_synced",
    status: "active",
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("POST /api/stripe/checkout owner gate", () => {
  it("refuses non-owners before starting Stripe checkout", async () => {
    queryActiveMembership.mockResolvedValue({
      data: { household_id: householdId, role: "member" },
      error: null,
    });

    const response = await postCheckout();
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body).toEqual({
      error: "Only the household owner can manage billing.",
    });
    expect(createStripeClient).not.toHaveBeenCalled();
  });

  it("refuses teens before starting Stripe checkout", async () => {
    queryActiveMembership.mockResolvedValue({
      data: { household_id: householdId, role: "teen" },
      error: null,
    });

    const response = await postCheckout();
    expect(response.status).toBe(403);
    expect(createStripeClient).not.toHaveBeenCalled();
  });
});

describe("POST /api/stripe/checkout idempotency", () => {
  it("refuses checkout when the household row is already paid", async () => {
    loadSubscription.mockResolvedValue({
      stripe_customer_id: "cus_existing",
      status: "active",
    });

    const response = await postCheckout();
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: CHECKOUT_ALREADY_SUBSCRIBED });
    expect(createStripeClient).not.toHaveBeenCalled();
  });

  it("syncs and refuses when Stripe already has a paying subscription", async () => {
    loadSubscription.mockResolvedValue({
      stripe_customer_id: "cus_existing",
      status: "none",
    });
    findPayingStripeSubscription.mockResolvedValue({ id: "sub_live" });

    const response = await postCheckout();
    expect(response.status).toBe(409);
    expect(saveSubscription).toHaveBeenCalledWith(
      householdId,
      expect.objectContaining({
        stripe_customer_id: "cus_existing",
        stripe_subscription_id: "sub_synced",
      }),
      expect.objectContaining({ stripeEventCreatedAt: expect.any(Number) })
    );
    const checkoutSessionsCreate = vi.fn();
    createStripeClient.mockReturnValue({
      checkout: { sessions: { create: checkoutSessionsCreate } },
    });
    expect(checkoutSessionsCreate).not.toHaveBeenCalled();
  });

  it("reuses an open Checkout session for the same price", async () => {
    loadSubscription.mockResolvedValue({ stripe_customer_id: "cus_existing" });
    findCheckoutSessionsForPrice.mockResolvedValue({
      open: { url: "https://checkout.stripe.com/reused" },
      latest: { id: "cs_open" },
    });
    const checkoutSessionsCreate = vi.fn();
    createStripeClient.mockReturnValue({
      checkout: { sessions: { create: checkoutSessionsCreate } },
    });

    const response = await postCheckout();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://checkout.stripe.com/reused",
    });

    expect(checkoutSessionsCreate).not.toHaveBeenCalled();
  });

  it("uses Stripe idempotency when creating a customer and checkout session", async () => {
    const customersCreate = vi.fn().mockResolvedValue({ id: "cus_new" });
    const checkoutSessionsCreate = vi
      .fn()
      .mockResolvedValue({ url: "https://checkout.stripe.com/new" });
    createStripeClient.mockReturnValue({
      customers: { create: customersCreate },
      checkout: { sessions: { create: checkoutSessionsCreate } },
    });

    const response = await postCheckout();
    expect(response.status).toBe(200);
    expect(customersCreate).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: { household_id: householdId } }),
      { idempotencyKey: `hearth-customer-${householdId}` }
    );
    expect(checkoutSessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({ customer: "cus_new", mode: "subscription" }),
      {
        idempotencyKey: `hearth-checkout-${householdId}-none-none-none-first_month_free-${BUCKET}`,
      }
    );
  });

  it("allows checkout again after a canceled subscription (distinct idempotency scope)", async () => {
    loadSubscription.mockResolvedValue({
      stripe_customer_id: "cus_existing",
      stripe_subscription_id: "sub_old",
      status: "canceled",
    });
    const checkoutSessionsCreate = vi
      .fn()
      .mockResolvedValue({ url: "https://checkout.stripe.com/again" });
    createStripeClient.mockReturnValue({
      checkout: { sessions: { create: checkoutSessionsCreate } },
    });

    const response = await postCheckout();
    expect(response.status).toBe(200);
    expect(checkoutSessionsCreate).toHaveBeenCalledWith(
      expect.anything(),
      {
        idempotencyKey: `hearth-checkout-${householdId}-canceled-sub_old-none-none-${BUCKET}`,
      }
    );
  });

  it("handles concurrent first-time checkout with matching idempotency keys", async () => {
    const customersCreate = vi.fn().mockResolvedValue({ id: "cus_race" });
    const checkoutSessionsCreate = vi
      .fn()
      .mockResolvedValue({ url: "https://checkout.stripe.com/race" });
    createStripeClient.mockReturnValue({
      customers: { create: customersCreate },
      checkout: { sessions: { create: checkoutSessionsCreate } },
    });

    const [first, second] = await Promise.all([postCheckout(), postCheckout()]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);

    const customerKeys = customersCreate.mock.calls.map(
      (call) => (call[1] as { idempotencyKey: string }).idempotencyKey
    );
    expect(customerKeys).toEqual([
      `hearth-customer-${householdId}`,
      `hearth-customer-${householdId}`,
    ]);

    const checkoutKeys = checkoutSessionsCreate.mock.calls.map(
      (call) => (call[1] as { idempotencyKey: string }).idempotencyKey
    );
    expect(new Set(checkoutKeys).size).toBe(1);
    expect(checkoutKeys[0]).toBe(
      `hearth-checkout-${householdId}-none-none-none-first_month_free-${BUCKET}`
    );

    // The shared key is only meaningful if the bodies replay identically too:
    // the trial_end is derived from the same bucket, never a wall-clock read.
    const trialEnds = checkoutSessionsCreate.mock.calls.map(
      (call) => (call[0] as { subscription_data: { trial_end: number } }).subscription_data.trial_end
    );
    expect(new Set(trialEnds).size).toBe(1);
    expect(trialEnds[0]).toBe(EXPECTED_TRIAL_END);
  });

  it("starts a new checkout after an expired session (distinct idempotency scope)", async () => {
    loadSubscription.mockResolvedValue({
      stripe_customer_id: "cus_existing",
    });
    findCheckoutSessionsForPrice.mockResolvedValue({
      open: null,
      latest: { id: "cs_expired_prior" },
    });
    const checkoutSessionsCreate = vi
      .fn()
      .mockResolvedValue({ url: "https://checkout.stripe.com/retry" });
    createStripeClient.mockReturnValue({
      checkout: { sessions: { create: checkoutSessionsCreate } },
    });

    const response = await postCheckout();
    expect(response.status).toBe(200);
    expect(checkoutSessionsCreate).toHaveBeenCalledWith(
      expect.anything(),
      {
        idempotencyKey: `hearth-checkout-${householdId}-none-none-cs_expired_prior-first_month_free-${BUCKET}`,
      }
    );
  });
});

describe("POST /api/stripe/checkout App Store gate", () => {
  it("refuses checkout when the household is already covered by Apple", async () => {
    loadActiveAppStoreSubscription.mockResolvedValue({
      original_transaction_id: "orig_apple",
      environment: "Production",
      status: "active",
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });

    const response = await postCheckout();
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: CHECKOUT_APPLE_COVERED });
    expect(createStripeClient).not.toHaveBeenCalled();
  });

  it("refuses to reuse a stale open session once Apple becomes active", async () => {
    loadSubscription.mockResolvedValue({ stripe_customer_id: "cus_existing" });
    findCheckoutSessionsForPrice.mockResolvedValue({
      open: { url: "https://checkout.stripe.com/stale" },
      latest: { id: "cs_stale" },
    });
    loadActiveAppStoreSubscription.mockResolvedValue({
      original_transaction_id: "orig_apple",
      environment: "Production",
      status: "active",
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });

    const response = await postCheckout();
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: CHECKOUT_APPLE_COVERED });
    // The gate runs before any Stripe client is created, so the stale session
    // is never handed back.
    expect(createStripeClient).not.toHaveBeenCalled();
    expect(findCheckoutSessionsForPrice).not.toHaveBeenCalled();
  });

  it("fails closed when the App Store read errors", async () => {
    loadActiveAppStoreSubscription.mockRejectedValue(
      new Error("app_store_subscriptions unavailable")
    );

    const response = await postCheckout();
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "Could not start checkout. Please try again.",
    });
    expect(createStripeClient).not.toHaveBeenCalled();
  });

  it("does not offer a trial to a household that previously used the App Store", async () => {
    hasAnyAppStoreSubscription.mockResolvedValue(true);
    const customersCreate = vi.fn().mockResolvedValue({ id: "cus_new" });
    const checkoutSessionsCreate = vi
      .fn()
      .mockResolvedValue({ url: "https://checkout.stripe.com/no-trial" });
    createStripeClient.mockReturnValue({
      customers: { create: customersCreate },
      checkout: { sessions: { create: checkoutSessionsCreate } },
    });

    const response = await postCheckout();
    expect(response.status).toBe(200);
    expect(checkoutSessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: { household_id: householdId, trial_offer: "none" },
        subscription_data: { metadata: { household_id: householdId } },
      }),
      {
        idempotencyKey: `hearth-checkout-${householdId}-none-none-none-none-${BUCKET}`,
      }
    );
  });
});

describe("POST /api/stripe/checkout first-month trial", () => {
  it("offers one free month on a first monthly checkout", async () => {
    const customersCreate = vi.fn().mockResolvedValue({ id: "cus_new" });
    const checkoutSessionsCreate = vi
      .fn()
      .mockResolvedValue({ url: "https://checkout.stripe.com/trial" });
    createStripeClient.mockReturnValue({
      customers: { create: customersCreate },
      checkout: { sessions: { create: checkoutSessionsCreate } },
    });

    const response = await postCheckout({ interval: "monthly" });
    expect(response.status).toBe(200);
    expect(checkoutSessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: { household_id: householdId, trial_offer: "first_month_free" },
        subscription_data: expect.objectContaining({
          metadata: { household_id: householdId },
          trial_end: EXPECTED_TRIAL_END,
        }),
      }),
      expect.anything()
    );
  });

  it("offers one free month on a first yearly checkout too", async () => {
    const customersCreate = vi.fn().mockResolvedValue({ id: "cus_new" });
    const checkoutSessionsCreate = vi
      .fn()
      .mockResolvedValue({ url: "https://checkout.stripe.com/trial-yearly" });
    createStripeClient.mockReturnValue({
      customers: { create: customersCreate },
      checkout: { sessions: { create: checkoutSessionsCreate } },
    });

    const response = await postCheckout({ interval: "yearly" });
    expect(response.status).toBe(200);
    expect(checkoutSessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        subscription_data: expect.objectContaining({
          trial_end: expect.any(Number),
        }),
      }),
      expect.anything()
    );
  });

  it("does not offer a trial to a household whose Stripe customer already has a subscription", async () => {
    loadSubscription.mockResolvedValue({ stripe_customer_id: "cus_existing" });
    hasAnyStripeSubscription.mockResolvedValue(true);
    const checkoutSessionsCreate = vi
      .fn()
      .mockResolvedValue({ url: "https://checkout.stripe.com/no-trial" });
    createStripeClient.mockReturnValue({
      checkout: { sessions: { create: checkoutSessionsCreate } },
    });

    const response = await postCheckout();
    expect(response.status).toBe(200);
    expect(checkoutSessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: { household_id: householdId, trial_offer: "none" },
        subscription_data: { metadata: { household_id: householdId } },
      }),
      {
        idempotencyKey: `hearth-checkout-${householdId}-none-none-none-none-${BUCKET}`,
      }
    );
  });
});
