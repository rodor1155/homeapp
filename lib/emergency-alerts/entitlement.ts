/*
 * The paid gate for the live-alerts and forecast tools.
 *
 * `getEntitlements` is deliberately generous for existing features: with
 * billing switched off it answers "paid / unconfigured" so turning billing on
 * later never takes something away. These two tools are different — they pull
 * live, metered feeds from third parties (Met Office, the Environment Agency,
 * GOV.UK and the WeatherKit 48-hour forecast), so they are full-service and
 * must only ever be fetched for a household that is actually paying.
 *
 * Allowed: an active or trialing Stripe subscription, an App Store
 * subscription whose access has not ended (including its grace period, since
 * `getEntitlements` only reports `source: "app_store"` while the signed dates
 * say access is still current), or the App Review demo account (the existing
 * server-side REVIEW_DEMO_EMAIL policy).
 *
 * Blocked: everything else — free, expired, missing, a DB read error (all of
 * which resolve to `plan: "free"` / `source: "none"` in `getEntitlements`),
 * and billing being unconfigured (which resolves to `plan: "paid"` /
 * `source: "unconfigured"` and is deliberately NOT on the allow-list, so these
 * tools fail closed rather than becoming free whenever billing is switched
 * off).
 */

import type { Entitlements } from "@/lib/billing";

/** The only entitlement sources that make these tools available. */
const FULL_SERVICE_SOURCES = new Set(["stripe", "app_store", "review_demo"]);

export function isFullServiceEntitled(entitlements: Entitlements): boolean {
  return (
    entitlements.plan === "paid" &&
    FULL_SERVICE_SOURCES.has(entitlements.source)
  );
}

/** Shown when a household has not paid for these full-service tools. */
export const FULL_SERVICE_MESSAGE =
  "Live alerts and the 48-hour forecast are part of Hearth Household.";

/**
 * The subscription status to show next to the weather / live-feeds entry
 * points (Home screen and the Emergency plan hub). Built on the same
 * `isFullServiceEntitled` result the alert and forecast API routes enforce,
 * so what the user sees always matches what the APIs will actually allow.
 */
export type LiveFeedsStatus = {
  /** True when the household can open the live weather/forecast tools. */
  entitled: boolean;
  /** One-line status shown beside the entry points. */
  label: string;
  /** Longer explanation, shown when the household has not paid. */
  detail: string;
};

export function liveFeedsStatus(entitled: boolean): LiveFeedsStatus {
  return entitled
    ? {
        entitled: true,
        label: "Included in your Hearth Household plan",
        detail:
          "Live weather, flood and emergency alerts and the 48-hour forecast are included.",
      }
    : {
        entitled: false,
        label: "Live weather and the 48-hour forecast need Hearth Household",
        detail:
          "Major incidents stay free — live weather, flood and emergency alerts plus the 48-hour forecast are part of Hearth Household.",
      };
}
