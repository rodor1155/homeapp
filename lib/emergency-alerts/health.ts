/*
 * UKHSA heat & cold health alerts.
 *
 * The Met Office / UKHSA "Weather Health Alerting System" publishes alerts on
 * GOV.UK as guidance, not as a keyless machine feed we can read. Both heat and
 * cold are therefore official fallback links with the gap stated — no news
 * scraping, no guessing.
 */

import { nowIso } from "./format";
import type { SourceResult } from "./types";

export const UKHSA_HEAT_ALERTS =
  "https://www.gov.uk/guidance/heat-health-alerting-system";
export const UKHSA_COLD_ALERTS =
  "https://www.gov.uk/government/collections/cold-weather-and-health";

/** UKHSA heat-health alerting — official fallback. */
export function loadHealthHeat(): SourceResult {
  return {
    id: "health-heat",
    label: "Heat-health alerts",
    provider: "UK Health Security Agency",
    attributionUrl: UKHSA_HEAT_ALERTS,
    status: "unavailable",
    fetchedAt: nowIso(),
    message:
      "Heat-health alerts are published as official guidance, not a live feed, so we link you to the latest advice.",
    fallbackUrl: UKHSA_HEAT_ALERTS,
    items: [],
  };
}

/** UKHSA cold-health alerting — official fallback. */
export function loadHealthCold(): SourceResult {
  return {
    id: "health-cold",
    label: "Cold-health alerts",
    provider: "UK Health Security Agency",
    attributionUrl: UKHSA_COLD_ALERTS,
    status: "unavailable",
    fetchedAt: nowIso(),
    message:
      "Cold-health alerts are published as official guidance, not a live feed, so we link you to the latest advice.",
    fallbackUrl: UKHSA_COLD_ALERTS,
    items: [],
  };
}
