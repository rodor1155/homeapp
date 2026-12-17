import { describe, expect, it, vi } from "vitest";

import {
  FIRST_MONTH_TRIAL_OFFER,
  findCheckoutSessionsForPrice,
  type TrialOffer,
} from "@/lib/billing";

const PRICE = "price_gbp_monthly";
const OTHER_PRICE = "price_gbp_yearly";
const HOUSEHOLD = "hh_1";

type StripeArg = Parameters<typeof findCheckoutSessionsForPrice>[0];

function fakeSession(
  id: string,
  opts: {
    metadata?: Record<string, string> | null;
    priceId?: string;
    status?: "open" | "complete" | "expired";
    householdId?: string;
  } = {}
): Record<string, unknown> {
  const householdId = opts.householdId ?? HOUSEHOLD;
  return {
    id,
    mode: "subscription",
    client_reference_id: householdId,
    metadata: opts.metadata === undefined ? { household_id: householdId } : opts.metadata,
    status: opts.status ?? "open",
    url: `https://checkout.stripe.com/${id}`,
    line_items: { data: [{ price: { id: opts.priceId ?? PRICE } }] },
  };
}

function fakeStripe(sessions: Record<string, unknown>[]) {
  const list = vi.fn().mockResolvedValue({ data: sessions, has_more: false });
  const expire = vi.fn().mockResolvedValue(undefined);
  return {
    stripe: {
      checkout: { sessions: { list, expire } },
    } as unknown as StripeArg,
    list,
    expire,
  };
}

function run(stripe: StripeArg, priceId = PRICE, offer: TrialOffer = FIRST_MONTH_TRIAL_OFFER) {
  return findCheckoutSessionsForPrice(
    stripe,
    "cus_1",
    HOUSEHOLD,
    priceId,
    offer
  );
}

describe("findCheckoutSessionsForPrice — single payable link", () => {
  it("reuses the newest matching open session and expires nothing", async () => {
    const open = fakeSession("cs_open", { metadata: { household_id: HOUSEHOLD, trial_offer: "first_month_free" } });
    const done = fakeSession("cs_done", {
      metadata: { household_id: HOUSEHOLD, trial_offer: "first_month_free" },
      status: "complete",
    });
    const { stripe, expire } = fakeStripe([open, done]);

    const result = await run(stripe);
    expect(result.open?.id).toBe("cs_open");
    expect(result.latest?.id).toBe("cs_open");
    expect(expire).not.toHaveBeenCalled();
  });

  it("expires an open session for the other plan before opening a new one", async () => {
    const yearly = fakeSession("cs_yearly", {
      metadata: { household_id: HOUSEHOLD, trial_offer: "first_month_free" },
      priceId: OTHER_PRICE,
    });
    const { stripe, expire } = fakeStripe([yearly]);

    const result = await run(stripe, PRICE);
    expect(result.open).toBeNull();
    expect(expire).toHaveBeenCalledWith("cs_yearly");
  });

  it("expires an open session minted under a stale (pre-offer) offer", async () => {
    const stale = fakeSession("cs_stale", { metadata: { household_id: HOUSEHOLD } });
    const { stripe, expire } = fakeStripe([stale]);

    const result = await run(stripe);
    expect(result.open).toBeNull();
    expect(expire).toHaveBeenCalledWith("cs_stale");
  });

  it("expires duplicate open sessions, keeping the newest payable link", async () => {
    const newest = fakeSession("cs_newest", { metadata: { household_id: HOUSEHOLD, trial_offer: "first_month_free" } });
    const older = fakeSession("cs_older", { metadata: { household_id: HOUSEHOLD, trial_offer: "first_month_free" } });
    const { stripe, expire } = fakeStripe([newest, older]);

    const result = await run(stripe);
    expect(result.open?.id).toBe("cs_newest");
    expect(expire).toHaveBeenCalledWith("cs_older");
    expect(expire).not.toHaveBeenCalledWith("cs_newest");
  });

  it("ignores sessions that belong to another household", async () => {
    const other = fakeSession("cs_other", { householdId: "hh_other" });
    const { stripe, expire } = fakeStripe([other]);

    const result = await run(stripe);
    expect(result.open).toBeNull();
    expect(result.latest).toBeNull();
    expect(expire).not.toHaveBeenCalled();
  });

  it("uses the newest Hearth session for idempotency scoping even when none are open", async () => {
    const expired = fakeSession("cs_expired", { status: "expired" });
    const { stripe } = fakeStripe([expired]);

    const result = await run(stripe);
    expect(result.open).toBeNull();
    expect(result.latest?.id).toBe("cs_expired");
  });

  it("follows Stripe pagination to find every open session", async () => {
    const page1 = fakeSession("cs_page1", { priceId: OTHER_PRICE });
    const page2 = fakeSession("cs_page2", { priceId: OTHER_PRICE });
    const { stripe, list, expire } = fakeStripe([]);
    list
      .mockResolvedValueOnce({ data: [page1], has_more: true })
      .mockResolvedValueOnce({ data: [page2], has_more: false });

    const result = await findCheckoutSessionsForPrice(
      stripe,
      "cus_1",
      HOUSEHOLD,
      PRICE,
      FIRST_MONTH_TRIAL_OFFER
    );
    expect(result.open).toBeNull();
    expect(expire).toHaveBeenCalledWith("cs_page1");
    expect(expire).toHaveBeenCalledWith("cs_page2");
  });
});
