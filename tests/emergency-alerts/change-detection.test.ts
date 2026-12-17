import { describe, expect, it } from "vitest";
import {
  buildSnapshot,
  changedSince,
  type SnapshotMap,
} from "@/lib/emergency-alerts/change-detection";
import type { AlertsPayload, ForecastResult } from "@/lib/emergency-alerts/types";

function source(id: string, status: string, headline: string) {
  return {
    id: id as AlertsPayload["sources"][number]["id"],
    label: id,
    provider: "x",
    attributionUrl: "https://example.com",
    status: status as AlertsPayload["sources"][number]["status"],
    fetchedAt: "2026-12-17T10:00:00Z",
    items: headline
      ? [
          {
            id: `${id}-1`,
            severity: "warning" as const,
            headline,
            area: "UK",
            scope: "national" as const,
          },
        ]
      : [],
  };
}

const payload = (overrides?: Partial<AlertsPayload>): AlertsPayload => ({
  generatedAt: "2026-12-17T10:00:00Z",
  areaId: "london",
  areaLabel: "London",
  nation: "England",
  sources: [source("met-office", "clear", "Yellow warning of wind")],
  ...overrides,
});

describe("buildSnapshot", () => {
  it("keys by source id and the forecast", () => {
    const forecast = {
      status: "ok",
      locationId: "london",
      locationLabel: "London",
      fetchedAt: "2026-12-17T10:00:00Z",
      hours: [],
      attributionUrl: "https://example.com",
    } as ForecastResult;
    const snap = buildSnapshot(payload(), forecast);
    expect(snap["met-office"]).toBeTruthy();
    expect(snap["forecast"]).toBeTruthy();
  });
});

describe("changedSince", () => {
  it("reports the previous timestamp only for content that moved", () => {
    const prev: SnapshotMap = {
      "met-office": { fp: "A", at: "2026-12-17T09:00:00Z" },
      "flood-england": { fp: "B", at: "2026-12-17T09:00:00Z" },
    };
    const next: SnapshotMap = {
      "met-office": { fp: "A2", at: "2026-12-17T10:00:00Z" },
      "flood-england": { fp: "B", at: "2026-12-17T10:00:00Z" },
      "govuk-alerts": { fp: "C", at: "2026-12-17T10:00:00Z" },
    };
    const changed = changedSince(prev, next);
    expect(changed).toEqual({ "met-office": "2026-12-17T09:00:00Z" });
  });

  it("returns nothing on the very first look", () => {
    const next: SnapshotMap = { "met-office": { fp: "A", at: "t" } };
    expect(changedSince({}, next)).toEqual({});
  });
});
