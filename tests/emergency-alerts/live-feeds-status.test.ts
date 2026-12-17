import { describe, expect, it } from "vitest";

import {
  isFullServiceEntitled,
  liveFeedsStatus,
} from "@/lib/emergency-alerts/entitlement";
import type { Entitlements } from "@/lib/billing";

/* The status copy the Home screen and Emergency plan hub show must match the
   exact paid gate the alert/forecast API routes enforce. These pin the mapping
   from entitlement -> wording, including the important fact that unconfigured
   billing is NOT full-service entitled. */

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

describe("liveFeedsStatus", () => {
  it("labels a full-service household as included", () => {
    const status = liveFeedsStatus(
      isFullServiceEntitled(ent({ plan: "paid", source: "stripe" }))
    );
    expect(status.entitled).toBe(true);
    expect(status.label).toContain("Included in your Hearth Household plan");
  });

  it("labels a free household as needing Hearth Household", () => {
    const status = liveFeedsStatus(
      isFullServiceEntitled(ent({ plan: "free", source: "none" }))
    );
    expect(status.entitled).toBe(false);
    expect(status.label).toContain(
      "Live weather and the 48-hour forecast need Hearth Household"
    );
    expect(status.detail).toContain("Major incidents stay free");
  });

  it("treats unconfigured billing as not full-service entitled", () => {
    const entitlements = ent({ plan: "paid", source: "unconfigured" });
    expect(isFullServiceEntitled(entitlements)).toBe(false);
    expect(liveFeedsStatus(isFullServiceEntitled(entitlements)).entitled).toBe(
      false
    );
    expect(liveFeedsStatus(isFullServiceEntitled(entitlements)).label).toContain(
      "need Hearth Household"
    );
  });
});
