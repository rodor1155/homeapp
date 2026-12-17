import { describe, expect, it, vi } from "vitest";

import {
  FIRST_MONTH_TRIAL_OFFER,
  hasAnyStripeSubscription,
  isFirstCheckoutTrialEligible,
  NO_TRIAL_OFFER,
  trialForCheckout,
} from "@/lib/billing";
import {
  addUtcMonths,
  firstMonthTrialEndSeconds,
} from "@/lib/plan";

describe("addUtcMonths — deterministic UTC month-end handling", () => {
  it("moves to the same day next month", () => {
    const from = new Date(Date.UTC(2026, 5, 15, 12, 30, 45, 123)); // 15 Jun 2026
    expect(addUtcMonths(from, 1).toISOString()).toBe("2026-07-15T12:30:45.123Z");
  });

  it("clamps a day that does not exist in the target month", () => {
    const jan31 = new Date(Date.UTC(2026, 0, 31));
    expect(addUtcMonths(jan31, 1).toISOString()).toBe("2026-02-28T00:00:00.000Z");
    expect(addUtcMonths(new Date(Date.UTC(2026, 2, 31)), 1).toISOString()).toBe(
      "2026-04-30T00:00:00.000Z"
    );
  });

  it("uses the leap day when February has 29 days", () => {
    const jan31 = new Date(Date.UTC(2028, 0, 31));
    expect(addUtcMonths(jan31, 1).toISOString()).toBe("2028-02-29T00:00:00.000Z");
  });

  it("carries across the year boundary", () => {
    const dec31 = new Date(Date.UTC(2026, 11, 31));
    expect(addUtcMonths(dec31, 1).toISOString()).toBe("2027-01-31T00:00:00.000Z");
  });

  it("keeps the time of day", () => {
    const from = new Date(Date.UTC(2026, 0, 31, 23, 59, 59, 999));
    expect(addUtcMonths(from, 1).toISOString()).toBe("2026-02-28T23:59:59.999Z");
  });
});

describe("firstMonthTrialEndSeconds", () => {
  it("returns unix seconds exactly one calendar month out", () => {
    const now = new Date(Date.UTC(2026, 11, 17, 10, 0, 0)); // 17 Dec 2026
    expect(firstMonthTrialEndSeconds(now)).toBe(
      Math.floor(Date.UTC(2027, 0, 17, 10, 0, 0) / 1000)
    );
  });
});

describe("first-checkout trial eligibility", () => {
  it("is eligible only when no subscription has ever been stored", () => {
    expect(isFirstCheckoutTrialEligible(null)).toBe(true);
    expect(isFirstCheckoutTrialEligible({ stripe_subscription_id: null })).toBe(
      true
    );
    expect(
      isFirstCheckoutTrialEligible({ stripe_subscription_id: "sub_old" })
    ).toBe(false);
  });

});

describe("trialForCheckout", () => {
  it("sets a trial_end for the first-month offer only", () => {
    const trial = trialForCheckout(FIRST_MONTH_TRIAL_OFFER);
    expect(trial).toMatchObject({ trial_end: expect.any(Number) });
    expect((trial as { trial_end: number }).trial_end).toBeGreaterThan(
      Math.floor(Date.now() / 1000)
    );
  });

  it("offers no trial to an ineligible household", () => {
    expect(trialForCheckout(NO_TRIAL_OFFER)).toEqual({});
  });
});

describe("hasAnyStripeSubscription", () => {
  it("lists with status 'all' so a cancelled subscription still counts", async () => {
    const list = vi.fn().mockResolvedValue({
      data: [{ id: "sub_canceled", status: "canceled" }],
    });
    const stripe = {
      subscriptions: { list },
    } as unknown as Parameters<typeof hasAnyStripeSubscription>[0];

    expect(await hasAnyStripeSubscription(stripe, "cus_1")).toBe(true);
    expect(list).toHaveBeenCalledWith({
      customer: "cus_1",
      status: "all",
      limit: 1,
    });
  });

  it("is false when the customer has no subscriptions at all", async () => {
    const list = vi.fn().mockResolvedValue({ data: [] });
    const stripe = {
      subscriptions: { list },
    } as unknown as Parameters<typeof hasAnyStripeSubscription>[0];

    expect(await hasAnyStripeSubscription(stripe, "cus_1")).toBe(false);
  });
});
