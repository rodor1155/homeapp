/*
 * "Changed since your last look" detection — pure and client-safe (no DOM).
 *
 * The client keeps a per-area snapshot of each source's fingerprint + the
 * forecast in localStorage, then diffs it against the freshly fetched payload.
 * `changedSince` returns the previous timestamp for every source whose content
 * moved, so the UI can say "Changed · was 14:05" without re-fetching.
 */

import { fingerprint } from "./format";
import type { AlertsPayload, ForecastResult } from "./types";

export type SnapshotEntry = { fp: string; at: string };
export type SnapshotMap = Record<string, SnapshotEntry>;

export function buildSnapshot(
  payload: AlertsPayload,
  forecast: ForecastResult | null,
): SnapshotMap {
  const map: SnapshotMap = {};
  for (const source of payload.sources) {
    map[source.id] = {
      fp: fingerprint({ status: source.status, items: source.items }),
      at: source.fetchedAt,
    };
  }
  if (forecast) {
    map["forecast"] = {
      fp: fingerprint({ status: forecast.status, hours: forecast.hours }),
      at: forecast.fetchedAt,
    };
  }
  return map;
}

/** key → previous `at` timestamp, only for keys whose content changed. */
export function changedSince(
  previous: SnapshotMap,
  next: SnapshotMap,
): Record<string, string> {
  const changed: Record<string, string> = {};
  for (const [key, nextEntry] of Object.entries(next)) {
    const prevEntry = previous[key];
    if (!prevEntry) continue; // first look — nothing to compare against
    if (prevEntry.fp !== nextEntry.fp) changed[key] = prevEntry.at;
  }
  return changed;
}
