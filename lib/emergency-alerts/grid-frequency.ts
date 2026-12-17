/*
 * GB electricity grid frequency (Elexon BMRS).
 *
 * The balancing frequency is published by Elexon's Balancing Mechanism
 * Reporting Service on a public, keyless JSON endpoint:
 *   https://data.elexon.co.uk/bmrs/api/v1/system/frequency?from=…&to=…&format=json
 * We fetch the last 30 minutes (UTC), keep the newest valid observation and a
 * short history for a "trend" line, and show it as a purely informational
 * metric.
 *
 * The frequency alone must never be read as an outage signal — a local power
 * cut does not move the national frequency, and the UI says so. When the feed
 * is unreachable or stale we show an official fallback link, never a "clear".
 *
 * Licence: BMRS data requires attribution — "Contains BMRS data © Elexon
 * Limited copyright and database right [year]." — which the UI prints.
 */

import { httpGet, type FetchFn } from "./fetch";
import { nowIso, parseIso } from "./format";
import type { GridFrequencyMetric, GridFrequencyReading, SourceResult } from "./types";

export const ELEXON_BMRS_FREQUENCY_URL =
  "https://data.elexon.co.uk/bmrs/api/v1/system/frequency";

export const ELEXON_BMRS_DOCS_URL =
  "https://bmrs.elexon.co.uk/api-documentation/endpoint/system/frequency";

export const ELEXON_LICENCE_URL =
  "https://www.elexon.co.uk/bsc/data/balancing-mechanism-reporting-agent/copyright-licence-bmrs-data/";

/** How far back we ask for readings. */
export const FREQUENCY_WINDOW_MINUTES = 30;

/** A newest observation older than this is shown as "outdated", not "live". */
export const FREQUENCY_STALE_AFTER_MINUTES = 30;

/** The required attribution line, with the actual copyright year filled in. */
export function elexonAttribution(year: number): string {
  return `Contains BMRS data © Elexon Limited copyright and database right ${year}.`;
}

type ElexonFrequencyResponse = {
  data?: Array<{ measurementTime?: string; frequency?: number | null }>;
};

/** Parse the Elexon frequency JSON into ordered, valid readings. Pure. */
export function parseGridFrequency(body: string): GridFrequencyReading[] {
  let parsed: ElexonFrequencyResponse;
  try {
    parsed = JSON.parse(body) as ElexonFrequencyResponse;
  } catch {
    return [];
  }

  const data = Array.isArray(parsed.data) ? parsed.data : [];
  const readings: GridFrequencyReading[] = [];
  for (const entry of data) {
    const time = entry.measurementTime;
    const frequencyHz = entry.frequency;
    if (!time || typeof frequencyHz !== "number" || !Number.isFinite(frequencyHz)) {
      continue;
    }
    readings.push({ time, frequencyHz });
  }
  readings.sort((a, b) => a.time.localeCompare(b.time));
  return readings;
}

/** Collapse readings into the metric the UI shows, newest observation first. */
export function summariseGridFrequency(
  readings: GridFrequencyReading[],
): GridFrequencyMetric | null {
  if (readings.length === 0) return null;
  const newest = readings[readings.length - 1];
  let minHz = newest.frequencyHz;
  let maxHz = newest.frequencyHz;
  for (const reading of readings) {
    if (reading.frequencyHz < minHz) minHz = reading.frequencyHz;
    if (reading.frequencyHz > maxHz) maxHz = reading.frequencyHz;
  }
  return {
    currentHz: newest.frequencyHz,
    observedAt: newest.time,
    minHz,
    maxHz,
    history: readings,
  };
}

/** The dynamic UTC window URL for the last 30 minutes. */
export function gridFrequencyUrl(from: string, to: string): string {
  const params = new URLSearchParams({ from, to, format: "json" });
  return `${ELEXON_BMRS_FREQUENCY_URL}?${params.toString()}`;
}

/** ISO 8601 to the second, matching the documented Elexon window format. */
function toUtcSeconds(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * Elexon / National Grid ESO system frequency — live informational metric.
 * `now` is injectable so the window and staleness are deterministic in tests.
 */
export async function loadGridFrequency(
  fetchImpl?: FetchFn,
  now: Date = new Date(),
): Promise<SourceResult> {
  const fetchedAt = nowIso(now);
  const to = toUtcSeconds(now);
  const from = toUtcSeconds(
    new Date(now.getTime() - FREQUENCY_WINDOW_MINUTES * 60_000),
  );

  const attributionNote = elexonAttribution(now.getUTCFullYear());

  const result = await httpGet(gridFrequencyUrl(from, to), { fetchImpl });

  if (!result.ok) {
    return {
      id: "grid-frequency",
      label: "National grid frequency",
      provider: "Elexon",
      attributionUrl: ELEXON_LICENCE_URL,
      attributionNote,
      status: "unavailable",
      fetchedAt,
      message:
        "We could not reach the Elexon grid-frequency feed right now. Frequency shows the balance of the national grid, not local power cuts.",
      fallbackUrl: ELEXON_BMRS_DOCS_URL,
      items: [],
    };
  }

  const readings = parseGridFrequency(result.body);
  const metric = summariseGridFrequency(readings);

  if (!metric) {
    return {
      id: "grid-frequency",
      label: "National grid frequency",
      provider: "Elexon",
      attributionUrl: ELEXON_LICENCE_URL,
      attributionNote,
      status: "unavailable",
      fetchedAt,
      message:
        "The Elexon grid-frequency feed returned no usable readings just now. Frequency shows the balance of the national grid, not local power cuts.",
      fallbackUrl: ELEXON_BMRS_DOCS_URL,
      items: [],
    };
  }

  const newestAgeMs =
    now.getTime() - (parseIso(metric.observedAt)?.getTime() ?? 0);
  const stale = newestAgeMs > FREQUENCY_STALE_AFTER_MINUTES * 60_000;

  return {
    id: "grid-frequency",
    label: "National grid frequency",
    provider: "Elexon",
    attributionUrl: ELEXON_LICENCE_URL,
    attributionNote,
    status: stale ? "outdated" : "info",
    fetchedAt,
    message: stale
      ? "The latest frequency reading is older than usual, so treat it with care. Frequency shows the balance of the national grid, not local power cuts."
      : "The balance of the national electricity grid over the last 30 minutes. It is not a signal for local power cuts.",
    fallbackUrl: ELEXON_BMRS_DOCS_URL,
    items: [],
    metric,
  };
}
