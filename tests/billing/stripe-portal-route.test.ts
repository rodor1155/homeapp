import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/stripe/portal/route";

const householdId = "hh_test_portal";
const userId = "user_test_portal";

const loadHouseholdContext = vi.fn();
const queryActiveMembership = vi.fn();
const loadSubscription = vi.fn();
const createStripeClient = vi.fn();

vi.mock("@/lib/household", () => ({
  loadHouseholdContext: (...args: unknown[]) => loadHouseholdContext(...args),
  queryActiveMembership: (...args: unknown[]) => queryActiveMembership(...args),
}));

vi.mock("@/lib/billing", () => ({
  isStripeConfigured: () => true,
  loadSubscription: (...args: unknown[]) => loadSubscription(...args),
  createStripeClient: (...args: unknown[]) => createStripeClient(...args),
  returnUrl: (path: string) => `https://homeapp.test${path}`,
}));

function postPortal() {
  return POST(
    new Request("https://homeapp.test/api/stripe/portal", { method: "POST" })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  loadHouseholdContext.mockResolvedValue({
    supabase: {},
    user: { id: userId, email: "owner@example.com" },
    household: { id: householdId, name: "Test", locale: "UK" },
    property: null,
  });
  loadSubscription.mockResolvedValue({
    stripe_customer_id: "cus_test",
    stripe_subscription_id: "sub_test",
  });
});

describe("POST /api/stripe/portal", () => {
  it("refuses non-owners before opening Stripe", async () => {
    queryActiveMembership.mockResolvedValue({
      data: { household_id: householdId, role: "member" },
      error: null,
    });

    const response = await postPortal();
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body).toEqual({
      error: "Only the household owner can manage billing.",
    });
    expect(createStripeClient).not.toHaveBeenCalled();
  });

  it("refuses teens before opening Stripe", async () => {
    queryActiveMembership.mockResolvedValue({
      data: { household_id: householdId, role: "teen" },
      error: null,
    });

    const response = await postPortal();
    expect(response.status).toBe(403);
    expect(createStripeClient).not.toHaveBeenCalled();
  });

  it("creates a billing portal session for the household owner", async () => {
    queryActiveMembership.mockResolvedValue({
      data: { household_id: householdId, role: "owner" },
      error: null,
    });
    const billingPortalSessionsCreate = vi
      .fn()
      .mockResolvedValue({ url: "https://billing.stripe.com/session/test" });
    createStripeClient.mockReturnValue({
      billingPortal: { sessions: { create: billingPortalSessionsCreate } },
    });

    const response = await postPortal();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ url: "https://billing.stripe.com/session/test" });
    expect(billingPortalSessionsCreate).toHaveBeenCalledWith({
      customer: "cus_test",
      return_url: "https://homeapp.test/settings",
    });
  });
});