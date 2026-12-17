/*
 * Hearth — global major incidents: aggregation and source health.
 *
 * The one server-side entry point the API route calls. It:
 *  1. serves a short-lived in-process cache so a flurry of dashboard loads
 *     does not hammer the three public sources,
 *  2. fetches each provider independently, so one failure never hides the
 *     others' data (partial results are still useful),
 *  3. normalises, de-duplicates and groups into top issues via the pure
 *     functions in normalise.ts,
 *  4. records per-source health — ok / empty / error — and fails closed when
 *     every source is down.
 */

import "server-only";

import { cacheGet, cacheSet } from "@/lib/rate-limit";
import {
  buildTopIssues,
  dedupe,
  normaliseEonet,
  normaliseUkpn,
  normaliseUsgs,
  type EonetResponse,
  type IncidentWithCoords,
  type UkpnResponse,
  type UsgsResponse,
} from "@/lib/emergency-incidents/normalise";
import {
  fetchEonetOpenEvents,
  fetchUkpnOutages,
  fetchUsgsSignificant,
} from "@/lib/emergency-incidents/fetch";
import type {
  IncidentsFeed,
  SourceHealth,
  SourceId,
} from "@/lib/emergency-incidents/types";

const CACHE_KEY = "emergency-incidents:feed";
const CACHE_TTL_MS = 10 * 60 * 1000;

type SourceOutcome =
  | { id: SourceId; ok: true; incidents: IncidentWithCoords[]; checkedAt: string }
  | { id: SourceId; ok: false; message: string; checkedAt: string };

async function loadSource(
  id: SourceId,
  fetchFn: () => Promise<UsgsResponse | EonetResponse | UkpnResponse>,
  normaliseFn: (raw: never) => IncidentWithCoords[],
): Promise<SourceOutcome> {
  const checkedAt = new Date().toISOString();
  try {
    const raw = await fetchFn();
    const incidents = normaliseFn(raw as never);
    return { id, ok: true, incidents, checkedAt };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "unknown failure";
    return { id, ok: false, message, checkedAt };
  }
}

function healthFor(
  outcome: SourceOutcome,
  label: string,
): SourceHealth {
  if (!outcome.ok) {
    return {
      id: outcome.id,
      label,
      status: "error",
      message: outcome.message,
      checkedAt: outcome.checkedAt,
    };
  }
  if (outcome.incidents.length === 0) {
    return {
      id: outcome.id,
      label,
      status: "empty",
      message: "The provider answered but reported no current events.",
      checkedAt: outcome.checkedAt,
    };
  }
  return {
    id: outcome.id,
    label,
    status: "ok",
    message: `${outcome.incidents.length} event${outcome.incidents.length === 1 ? "" : "s"}.`,
    checkedAt: outcome.checkedAt,
  };
}

export async function getIncidentsFeed(): Promise<IncidentsFeed> {
  const cached = cacheGet<IncidentsFeed>(CACHE_KEY);
  if (cached) return cached;

  const [usgs, eonet, ukpn] = await Promise.all([
    loadSource("usgs", fetchUsgsSignificant, normaliseUsgs as (r: never) => IncidentWithCoords[]),
    loadSource("eonet", fetchEonetOpenEvents, normaliseEonet as (r: never) => IncidentWithCoords[]),
    loadSource("ukpn", fetchUkpnOutages, normaliseUkpn as (r: never) => IncidentWithCoords[]),
  ]);

  const incidents = dedupe([
    ...(usgs.ok ? usgs.incidents : []),
    ...(eonet.ok ? eonet.incidents : []),
    ...(ukpn.ok ? ukpn.incidents : []),
  ]);
  const topIssues = buildTopIssues(incidents);

  const sources: SourceHealth[] = [
    healthFor(usgs, "USGS significant earthquakes"),
    healthFor(eonet, "NASA EONET"),
    healthFor(ukpn, "UK Power Networks outages"),
  ];

  const anyOk = usgs.ok || eonet.ok || ukpn.ok;
  const feed: IncidentsFeed = {
    generatedAt: new Date().toISOString(),
    ok: anyOk,
    error: anyOk
      ? null
      : "Every source is unavailable right now. Please try again in a moment.",
    incidents,
    topIssues,
    sources,
  };

  // Only cache a useful answer; a total failure should be retried fresh so a
  // transient outage can recover without waiting out the TTL.
  if (anyOk) {
    cacheSet(CACHE_KEY, feed, CACHE_TTL_MS);
  }
  return feed;
}
