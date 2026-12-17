/*
 * Orchestrator: runs every source independently and folds them into the single
 * payload the dashboard renders. Each loader already turns its own failures
 * into an "unavailable" result, so one source going down never takes the rest
 * with it. `Promise.allSettled` is the second line of defence.
 */

import type { FetchFn } from "./fetch";
import {
  loadFloodEngland,
  loadFloodNearby,
  loadFloodNi,
  loadFloodScotland,
  loadFloodWales,
} from "./flood";
import { nowIso } from "./format";
import { loadGovUkAlerts } from "./govuk-alerts";
import { loadGridFrequency } from "./grid-frequency";
import { loadHealthCold, loadHealthHeat } from "./health";
import type { UkLocation } from "./locations";
import { loadMetOffice } from "./met-office";
import type { AlertsPayload, SourceId, SourceResult } from "./types";

const SOURCE_FALLBACK_META: Record<
  SourceId,
  { label: string; provider: string; fallbackUrl: string }
> = {
  "met-office": {
    label: "Severe weather warnings",
    provider: "Met Office",
    fallbackUrl: "https://www.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings",
  },
  "flood-england": {
    label: "Flood warnings (England)",
    provider: "Environment Agency",
    fallbackUrl: "https://check-for-flooding.service.gov.uk/",
  },
  "flood-nearby": {
    label: "Flood warnings near you (England)",
    provider: "Environment Agency",
    fallbackUrl: "https://check-for-flooding.service.gov.uk/",
  },
  "flood-wales": {
    label: "Flood warnings (Wales)",
    provider: "Natural Resources Wales",
    fallbackUrl: "https://naturalresources.wales/flooding",
  },
  "flood-scotland": {
    label: "Flood warnings (Scotland)",
    provider: "SEPA",
    fallbackUrl: "https://floodline.sepa.org.uk/live-flood-information/",
  },
  "flood-ni": {
    label: "Flood warnings (Northern Ireland)",
    provider: "nidirect",
    fallbackUrl: "https://www.nidirect.gov.uk/articles/check-risk-flooding-your-area",
  },
  "govuk-alerts": {
    label: "Emergency alerts",
    provider: "GOV.UK",
    fallbackUrl: "https://www.gov.uk/alerts/current-alerts",
  },
  "health-heat": {
    label: "Heat-health alerts",
    provider: "UK Health Security Agency",
    fallbackUrl: "https://www.gov.uk/guidance/heat-health-alerting-system",
  },
  "health-cold": {
    label: "Cold-health alerts",
    provider: "UK Health Security Agency",
    fallbackUrl: "https://www.gov.uk/government/collections/cold-weather-and-health",
  },
  "grid-frequency": {
    label: "National grid frequency",
    provider: "Elexon",
    fallbackUrl: "https://bmrs.elexon.co.uk/api-documentation/endpoint/system/frequency",
  },
};

function fallbackSource(id: SourceId): SourceResult {
  const meta = SOURCE_FALLBACK_META[id];
  return {
    id,
    label: meta.label,
    provider: meta.provider,
    attributionUrl: meta.fallbackUrl,
    status: "unavailable",
    fetchedAt: nowIso(),
    message: "This source could not be checked just now.",
    fallbackUrl: meta.fallbackUrl,
    items: [],
  };
}

/** Run all alert sources for an area and return the dashboard payload. */
export async function loadAlerts(
  location: UkLocation,
  fetchImpl?: FetchFn,
): Promise<AlertsPayload> {
  const tasks: { id: SourceId; run: Promise<SourceResult> }[] = [
    { id: "met-office", run: loadMetOffice(location.metOfficeRegion, fetchImpl) },
    { id: "flood-england", run: loadFloodEngland(fetchImpl) },
    { id: "flood-nearby", run: loadFloodNearby(location, fetchImpl) },
    { id: "flood-wales", run: Promise.resolve(loadFloodWales()) },
    { id: "flood-scotland", run: Promise.resolve(loadFloodScotland()) },
    { id: "flood-ni", run: Promise.resolve(loadFloodNi()) },
    { id: "govuk-alerts", run: loadGovUkAlerts(fetchImpl) },
    { id: "health-heat", run: Promise.resolve(loadHealthHeat()) },
    { id: "health-cold", run: Promise.resolve(loadHealthCold()) },
    { id: "grid-frequency", run: loadGridFrequency(fetchImpl) },
  ];

  const settled = await Promise.allSettled(tasks.map((t) => t.run));

  const sources = settled.map((result, index) =>
    result.status === "fulfilled" ? result.value : fallbackSource(tasks[index].id),
  );

  return {
    generatedAt: nowIso(),
    areaId: location.id,
    areaLabel: location.label,
    nation: location.nation,
    sources,
  };
}
