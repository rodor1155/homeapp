import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* Once a household becomes entitled through the App Store, any open Stripe
   checkout for it must be expired so it cannot also pay on the web. The call is
   best effort: a Stripe or database failure is swallowed and never breaks the
   purchase/restore that triggered it. */

const fromMock = vi.fn();
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({ from: fromMock }),
}));

const sessionsList = vi.fn();
const sessionsExpire = vi.fn();
vi.mock("stripe", () => ({
  default: vi.fn(() => ({
    checkout: { sessions: { list: sessionsList, expire: sessionsExpire } },
  })),
}));

import { expireOpenCheckoutSessionsForHousehold } from "@/lib/billing";

const HOUSEHOLD = "hh_1";
const CUSTOMER = "cus_1";

function session(
  id: string,
  opts: { status?: string; householdId?: string } = {}
): Record<string, unknown> {
  const householdId = opts.householdId ?? HOUSEHOLD;
  return {
    id,
    mode: "subscription",
    client_reference_id: householdId,
    metadata: { household_id: householdId },
    status: opts.status ?? "open",
    url: `https://checkout.stripe.com/${id}`,
    line_items: { data: [] },
  };
}

function subscriptionRow(stripeCustomerId: string | null) {
  return {
    household_id: HOUSEHOLD,
    stripe_customer_id: stripeCustomerId,
  };
}

function stubSubscription(stripeCustomerId: string | null) {
  fromMock.mockReturnValue({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({
          data: subscriptionRow(stripeCustomerId),
          error: null,
        }),
      }),
    }),
  });
}

beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_123");
  fromMock.mockReset();
  sessionsList.mockReset();
  sessionsExpire.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("expireOpenCheckoutSessionsForHousehold", () => {
  it("expires every open Hearth checkout for the household, and nothing else", async () => {
    stubSubscription(CUSTOMER);
    sessionsList.mockResolvedValue({
      data: [
        session("cs_open_1"),
        session("cs_open_2"),
        session("cs_complete", { status: "complete" }),
        session("cs_expired", { status: "expired" }),
        session("cs_other", { householdId: "hh_other" }),
      ],
      has_more: false,
    });

    await expireOpenCheckoutSessionsForHousehold(HOUSEHOLD);

    expect(sessionsExpire).toHaveBeenCalledWith("cs_open_1");
    expect(sessionsExpire).toHaveBeenCalledWith("cs_open_2");
    expect(sessionsExpire).not.toHaveBeenCalledWith("cs_complete");
    expect(sessionsExpire).not.toHaveBeenCalledWith("cs_expired");
    expect(sessionsExpire).not.toHaveBeenCalledWith("cs_other");
  });

  it("follows Stripe pagination to expire open sessions on later pages", async () => {
    stubSubscription(CUSTOMER);
    sessionsList
      .mockResolvedValueOnce({
        data: [session("cs_page1")],
        has_more: true,
      })
      .mockResolvedValueOnce({
        data: [session("cs_page2")],
        has_more: false,
      });

    await expireOpenCheckoutSessionsForHousehold(HOUSEHOLD);

    expect(sessionsExpire).toHaveBeenCalledWith("cs_page1");
    expect(sessionsExpire).toHaveBeenCalledWith("cs_page2");
  });

  it("does nothing when Stripe is not configured", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");

    await expireOpenCheckoutSessionsForHousehold(HOUSEHOLD);

    expect(fromMock).not.toHaveBeenCalled();
    expect(sessionsList).not.toHaveBeenCalled();
  });

  it("does nothing when the household has no Stripe customer", async () => {
    stubSubscription(null);

    await expireOpenCheckoutSessionsForHousehold(HOUSEHOLD);

    expect(sessionsList).not.toHaveBeenCalled();
    expect(sessionsExpire).not.toHaveBeenCalled();
  });

  it("swallows a Stripe failure so a purchase is never blocked", async () => {
    stubSubscription(CUSTOMER);
    sessionsList.mockRejectedValue(new Error("stripe unavailable"));

    await expect(
      expireOpenCheckoutSessionsForHousehold(HOUSEHOLD)
    ).resolves.toBeUndefined();
  });

  it("swallows a database failure so a purchase is never blocked", async () => {
    fromMock.mockImplementation(() => {
      throw new Error("database unavailable");
    });

    await expect(
      expireOpenCheckoutSessionsForHousehold(HOUSEHOLD)
    ).resolves.toBeUndefined();
  });
});
