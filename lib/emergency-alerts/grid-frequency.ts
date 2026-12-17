/*
 * GB electricity grid frequency (Elexon BMRS).
 *
 * The live balancing frequency is published by Elexon's Balancing Mechanism
 * Reporting Service behind a data-subscription API key; there is no keyless
 * machine feed we can rely on, and the frequency alone must never be read as
 * an outage signal — a local power cut does not move the national frequency.
 *
 * This source therefore stays a clearly-labelled official link. It is never
 * used to infer outages, and we say so on the screen.
 */

import { nowIso } from "./format";
import type { SourceResult } from "./types";

export const ELEXON_BMRS_URL = "https://bmreports.com/";
export const NATIONAL_GRID_ESO_FREQUENCY =
  "https://www.nationalgrideso.com/data-portal/system-frequency-fm";

/** Elexon / National Grid ESO system frequency — official fallback. */
export function loadGridFrequency(): SourceResult {
  return {
    id: "grid-frequency",
    label: "National grid frequency",
    provider: "Elexon / National Grid ESO",
    attributionUrl: ELEXON_BMRS_URL,
    status: "unavailable",
    fetchedAt: nowIso(),
    message:
      "Live grid frequency needs an Elexon data subscription we don't hold. It shows the balance of the national grid, not local power cuts.",
    fallbackUrl: NATIONAL_GRID_ESO_FREQUENCY,
    items: [],
  };
}
