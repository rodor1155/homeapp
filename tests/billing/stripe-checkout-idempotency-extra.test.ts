import { describe, expect, it } from "vitest";

import {
  checkoutCreateIdempotencyExtra,
  FIRST_MONTH_TRIAL_OFFER,
  NO_TRIAL_OFFER,
  stripeIdempotencyKey,
} from "@/lib/billing";

const BUCKET = 1_700_000_000;

describe("checkoutCreateIdempotencyExtra", () => {
  it("scopes a first-time checkout to one household attempt, independent of price", () => {
    expect(
      checkoutCreateIdempotencyExtra(null, null, FIRST_MONTH_TRIAL_OFFER, BUCKET)
    ).toBe("none-none-none-first_month_free-1700000000");
  });

  it("changes scope after a prior attempt so a deliberate retry can create a new session", () => {
    expect(
      checkoutCreateIdempotencyExtra(
        { status: "none", stripe_subscription_id: null },
        "cs_expired",
        NO_TRIAL_OFFER,
        BUCKET
      )
    ).toBe("none-none-cs_expired-none-1700000000");
  });

  it("keeps resubscribe-after-cancel distinct from an earlier unpaid attempt", () => {
    expect(
      checkoutCreateIdempotencyExtra(
        { status: "canceled", stripe_subscription_id: "sub_old" },
        "cs_prior",
        NO_TRIAL_OFFER,
        BUCKET
      )
    ).toBe("canceled-sub_old-cs_prior-none-1700000000");
  });

  it("scopes the first-month-free offer distinctly from a no-trial attempt", () => {
    expect(
      checkoutCreateIdempotencyExtra(null, null, FIRST_MONTH_TRIAL_OFFER, BUCKET)
    ).toBe("none-none-none-first_month_free-1700000000");
    expect(checkoutCreateIdempotencyExtra(null, null, NO_TRIAL_OFFER, BUCKET)).toBe(
      "none-none-none-none-1700000000"
    );
  });

  it("keeps a retry in the same attempt bucket on the same key", () => {
    const key = checkoutCreateIdempotencyExtra(
      null,
      null,
      FIRST_MONTH_TRIAL_OFFER,
      BUCKET
    );
    expect(
      checkoutCreateIdempotencyExtra(null, null, FIRST_MONTH_TRIAL_OFFER, BUCKET)
    ).toBe(key);
  });

  it("uses a new key for a later attempt bucket", () => {
    expect(
      checkoutCreateIdempotencyExtra(
        null,
        null,
        FIRST_MONTH_TRIAL_OFFER,
        BUCKET + 60
      )
    ).not.toBe(
      checkoutCreateIdempotencyExtra(null, null, FIRST_MONTH_TRIAL_OFFER, BUCKET)
    );
  });
});

describe("stripeIdempotencyKey", () => {
  it("truncates overlong keys to Stripe's 255 character limit", () => {
    const long = "x".repeat(300);
    expect(stripeIdempotencyKey("checkout", "hh_1", long).length).toBe(255);
  });
});
