import { describe, expect, it } from "vitest";

import { findCheckoutSessionsForPrice } from "@/lib/billing";

const PRICE = "price_gbp_monthly";

type StripeArg = Parameters<typeof findCheckoutSessionsForPrice>[0];

function fakeSession(
  id: string,
  metadata: Record<string, string> | null,
  priceId = PRICE
): unknown {
  return {
    mode: "subscription",
    metadata,
    line_items: { data: [{ price: { id: priceId } }] },
    status: "open",
    url: `https://checkout.stripe.com/${id}`,
    id,
  };
}

function fakeStripe(sessions: unknown[]): StripeArg {
  return {
    checkout: { sessions: { list: async () => ({ data: sessions }) } },
  } as unknown as StripeArg;
}

describe("findCheckoutSessionsForPrice — offer-scoped reuse", () => {
  it("reuses only a session minted under the same offer", async () => {
    const month = fakeSession("cs_month", { trial_offer: "first_month_free" });
    const none = fakeSession("cs_none", { trial_offer: "none" });
    const stripe = fakeStripe([month, none]);

    const result = await findCheckoutSessionsForPrice(
      stripe,
      "cus_1",
      PRICE,
      "first_month_free"
    );
    expect(result.open?.id).toBe("cs_month");
    expect(result.latest?.id).toBe("cs_month");
  });

  it("does not reuse a session from before offers were recorded", async () => {
    const stale = fakeSession("cs_stale", { household_id: "hh_1" });
    const stripe = fakeStripe([stale]);

    const month = await findCheckoutSessionsForPrice(
      stripe,
      "cus_1",
      PRICE,
      "first_month_free"
    );
    expect(month.open).toBeNull();
    expect(month.latest).toBeNull();

    const none = await findCheckoutSessionsForPrice(
      stripe,
      "cus_1",
      PRICE,
      "none"
    );
    expect(none.open).toBeNull();
    expect(none.latest).toBeNull();
  });

  it("ignores sessions for a different price", async () => {
    const other = fakeSession("cs_other", { trial_offer: "first_month_free" }, "price_other");
    const stripe = fakeStripe([other]);

    const result = await findCheckoutSessionsForPrice(
      stripe,
      "cus_1",
      PRICE,
      "first_month_free"
    );
    expect(result.open).toBeNull();
    expect(result.latest).toBeNull();
  });
});
