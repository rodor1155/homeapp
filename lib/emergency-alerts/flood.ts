/*
 * Flood warnings and alerts.
 *
 * England uses the Environment Agency's open flood-monitoring API (Open
 * Government Licence) in two ways: a national list, and a nearby list scoped
 * to the chosen coarse area via the official `lat`/`long`/`dist` radius query.
 * Wales (Natural Resources Wales), Scotland (SEPA) and Northern Ireland
 * (nidirect) have no keyless machine-readable feed we can rely on, so those
 * three are presented as clearly-labelled official links with the gap called
 * out — never scraped.
 *
 * EA severity levels: 1 severe flood warning, 2 flood warning, 3 flood alert,
 * 4 warning no longer in force. We surface 1–3 as live items and count 4s as
 * recently cleared. A malformed or non-JSON response is a failure, not "clear".
 */

import type { FetchFn } from "./fetch";
import { httpGet } from "./fetch";
import { nowIso } from "./format";
import type { UkLocation } from "./locations";
import { SEVERITY_ORDER } from "./types";
import type { AlertItem, AlertSeverity, SourceId, SourceResult } from "./types";

export const EA_FLOOD_URL =
  "https://environment.data.gov.uk/flood-monitoring/id/floods";

export const CHECK_FOR_FLOODING_URL = "https://check-for-flooding.service.gov.uk/";

export const NRW_FLOOD_URL = "https://naturalresources.wales/flooding";
export const SEPA_FLOOD_URL =
  "https://floodline.sepa.org.uk/live-flood-information/";
export const NI_FLOOD_URL =
  "https://www.nidirect.gov.uk/articles/check-risk-flooding-your-area";

/** Radius for the nearby flood query, shown to the household in km. */
export const FLOOD_NEARBY_RADIUS_KM = 25;

const EA_SEVERITY: Record<number, AlertSeverity> = {
  1: "severe",
  2: "warning",
  3: "alert",
};

type EaRawItem = {
  description?: string;
  message?: string;
  severity?: string;
  severityLevel?: number;
  timeRaised?: string;
  timeSeverityChanged?: string;
  floodAreaID?: string;
  eaAreaName?: string;
  floodArea?: { county?: string };
};

export type EaFloodParse =
  | { ok: true; items: AlertItem[]; clearedCount: number }
  | { ok: false; reason: "malformed-json" | "missing-items" };

/** Parse the EA flood-monitoring JSON into live items + a cleared count. */
export function parseEaFloods(body: string): EaFloodParse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, reason: "malformed-json" };
  }

  const itemsArray = (parsed as { items?: unknown })?.items;
  if (!Array.isArray(itemsArray)) {
    return { ok: false, reason: "missing-items" };
  }

  const items: AlertItem[] = [];
  let clearedCount = 0;

  for (const entry of itemsArray as EaRawItem[]) {
    const level = entry.severityLevel;
    if (level === 4) {
      clearedCount += 1;
      continue;
    }
    const severity = EA_SEVERITY[level ?? -1];
    if (!severity) continue; // ignore anything unrecognised

    const county = entry.floodArea?.county ?? entry.eaAreaName ?? "";
    const place = entry.description ?? entry.floodAreaID ?? "an area of England";
    items.push({
      id: entry.floodAreaID ?? `ea-${items.length}`,
      severity,
      headline: entry.severity ?? "Flood warning",
      detail: entry.message?.trim() || undefined,
      area: county ? `${place} (${county})` : place,
      scope: "regional",
      issuedAt: entry.timeRaised || entry.timeSeverityChanged,
      link: CHECK_FOR_FLOODING_URL,
    });
  }

  items.sort((a, b) => {
    const sev = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sev !== 0) return sev;
    return (b.issuedAt ?? "").localeCompare(a.issuedAt ?? "");
  });

  return { ok: true, items, clearedCount };
}

/** Environment Agency — England (national, live). */
export async function loadFloodEngland(fetchImpl?: FetchFn): Promise<SourceResult> {
  return loadEaFloods(
    "flood-england",
    "Flood warnings (England)",
    `${EA_FLOOD_URL}?_limit=500`,
    undefined,
    fetchImpl,
  );
}

/** Environment Agency — England (within the chosen area's radius, live). */
export async function loadFloodNearby(
  location: UkLocation,
  fetchImpl?: FetchFn,
): Promise<SourceResult> {
  const params = new URLSearchParams({
    lat: location.latitude.toFixed(1),
    long: location.longitude.toFixed(1),
    dist: String(FLOOD_NEARBY_RADIUS_KM),
  });
  return loadEaFloods(
    "flood-nearby",
    `Flood warnings within ${FLOOD_NEARBY_RADIUS_KM} km`,
    `${EA_FLOOD_URL}?${params.toString()}`,
    location,
    fetchImpl,
  );
}

async function loadEaFloods(
  id: SourceId,
  label: string,
  url: string,
  location: UkLocation | undefined,
  fetchImpl?: FetchFn,
): Promise<SourceResult> {
  const fetchedAt = nowIso();

  const result = await httpGet(url, { fetchImpl });

  if (!result.ok) {
    return {
      id,
      label,
      provider: "Environment Agency",
      attributionUrl: CHECK_FOR_FLOODING_URL,
      status: "unavailable",
      fetchedAt,
      message: "We could not reach the Environment Agency right now.",
      fallbackUrl: CHECK_FOR_FLOODING_URL,
      items: [],
    };
  }

  const parsed = parseEaFloods(result.body);
  if (!parsed.ok) {
    return {
      id,
      label,
      provider: "Environment Agency",
      attributionUrl: CHECK_FOR_FLOODING_URL,
      status: "unavailable",
      fetchedAt,
      message: "The Environment Agency feed was unreadable, so we could not check it.",
      fallbackUrl: CHECK_FOR_FLOODING_URL,
      items: [],
    };
  }

  const { items, clearedCount } = parsed;
  const clearedNote =
    clearedCount > 0
      ? ` ${clearedCount} warning${clearedCount === 1 ? "" : "s"} recently lifted.`
      : "";

  const scopeNote = location
    ? ` near ${location.label}`
    : "";

  return {
    id,
    label,
    provider: "Environment Agency",
    attributionUrl: CHECK_FOR_FLOODING_URL,
    status: items.length > 0 ? "active" : "clear",
    fetchedAt,
    message:
      items.length === 0
        ? `No flood warnings or alerts in force${scopeNote}.${clearedNote}`
        : undefined,
    items,
  };
}

/** Builds one of the labelled official-fallback flood sources. */
function floodFallback(
  id: SourceId,
  label: string,
  provider: string,
  fallbackUrl: string,
  message: string,
): SourceResult {
  return {
    id,
    label,
    provider,
    attributionUrl: fallbackUrl,
    status: "unavailable",
    fetchedAt: nowIso(),
    message,
    fallbackUrl,
    items: [],
  };
}

/** Natural Resources Wales — official fallback (no keyless live feed). */
export function loadFloodWales(): SourceResult {
  return floodFallback(
    "flood-wales",
    "Flood warnings (Wales)",
    "Natural Resources Wales",
    NRW_FLOOD_URL,
    "We can't read live flood warnings for Wales, so we point you to the official service instead.",
  );
}

/** SEPA — official fallback (no keyless live feed). */
export function loadFloodScotland(): SourceResult {
  return floodFallback(
    "flood-scotland",
    "Flood warnings (Scotland)",
    "Scottish Environment Protection Agency",
    SEPA_FLOOD_URL,
    "We can't read live flood warnings for Scotland, so we point you to the official service instead.",
  );
}

/** Northern Ireland — official fallback (as specified). */
export function loadFloodNi(): SourceResult {
  return floodFallback(
    "flood-ni",
    "Flood warnings (Northern Ireland)",
    "nidirect",
    NI_FLOOD_URL,
    "Check the official Northern Ireland service for flood risk in your area.",
  );
}
