import { describe, expect, it } from "vitest";

import {
  FULL_SERVICE_MESSAGE,
  isFullServiceEntitled,
} from "@/lib/emergency-alerts/entitlement";
import type { Entitlements } from "@/lib/billing";

/* The full-service gate: only the sources `getEntitlements` reports for a
   household that is actually paying open the metered live-alerts/forecast
   tools. Everything else — including billing being switched off, which the
   rest of the app treats as "paid / unconfigured" — fails closed. */

function ent(overrides: Partial<Entitlements> = {}): Entitlements {
  return {
    plan: "free",
    canExport: false,
    canInvite: false,
    canAddFamilyDates: false,
    hasDocumentVault: false,
    renewalLimit: 5,
    activeSubscription: false,
    source: "none",
    appStoreAccessEndsAt: null,
    appStoreAutoRenew: null,
    ...overrides,
  };
}

describe("isFullServiceEntitled", () => {
  it.each([
    ["an active Stripe subscription", "stripe"],
    ["a trialing Stripe subscription", "stripe"],
    ["an active App Store subscription (grace period included)", "app_store"],
    ["the App Review demo account", "review_demo"],
  ] as const)("allows %s", (_label, source) => {
    expect(isFullServiceEntitled(ent({ plan: "paid", source }))).toBe(true);
  });

  it("blocks the free plan", () => {
    expect(isFullServiceEntitled(ent({ plan: "free", source: "none" }))).toBe(false);
  });

  it("blocks unconfigured billing (paid/unconfigured is not on the allow-list)", () => {
    expect(isFullServiceEntitled(ent({ plan: "paid", source: "unconfigured" }))).toBe(
      false
    );
  });

  it("blocks a paid plan with no recognised source", () => {
    expect(isFullServiceEntitled(ent({ plan: "paid", source: "none" }))).toBe(false);
  });

  it("ships a clear upgrade message for the 402 body", () => {
    expect(FULL_SERVICE_MESSAGE).toContain("Hearth Household");
  });
});
