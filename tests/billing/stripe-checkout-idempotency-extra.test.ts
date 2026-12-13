import { describe, expect, it } from "vitest";

import {
  checkoutCreateIdempotencyExtra,
  stripeIdempotencyKey,
} from "@/lib/billing";

describe("checkoutCreateIdempotencyExtra", () => {
  it("scopes concurrent first-time checkout to one Stripe idempotency key", () => {
    expect(checkoutCreateIdempotencyExtra("price_gbp_m", null, null)).toBe(
      "price_gbp_m-none-none-none"
    );
  });

  it("changes scope after a prior attempt so a deliberate retry can create a new session", () => {
    expect(
      checkoutCreateIdempotencyExtra(
        "price_gbp_m",
        { status: "none", stripe_subscription_id: null },
        "cs_expired"
      )
    ).toBe("price_gbp_m-none-none-cs_expired");
  });

  it("keeps resubscribe-after-cancel distinct from an earlier unpaid attempt", () => {
    expect(
      checkoutCreateIdempotencyExtra(
        "price_gbp_m",
        { status: "canceled", stripe_subscription_id: "sub_old" },
        "cs_prior"
      )
    ).toBe("price_gbp_m-canceled-sub_old-cs_prior");
  });
});

describe("stripeIdempotencyKey", () => {
  it("truncates overlong keys to Stripe's 255 character limit", () => {
    const long = "x".repeat(300);
    expect(stripeIdempotencyKey("checkout", "hh_1", long).length).toBe(255);
  });
});