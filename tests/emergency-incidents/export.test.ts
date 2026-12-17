import { describe, expect, it } from "vitest";
import {
  buildIncidentsExportJson,
  buildIncidentsHtml,
} from "@/lib/emergency-incidents/export";
import { emptyState } from "@/lib/emergency-incidents/store";
import type { IncidentsFeed } from "@/lib/emergency-incidents/types";

const feed: IncidentsFeed = {
  generatedAt: "2026-12-17T12:00:00.000Z",
  ok: true,
  error: null,
  incidents: [
    {
      id: "usgs:us7000u61t",
      category: "earthquake",
      title: "M 5.4 - 73 km ENE of Dingxi, China",
      place: "Dingxi, China",
      region: "asia",
      magnitude: 5.4,
      magnitudeKind: "magnitude",
      occurredAt: "2026-12-14T00:53:20.947Z",
      updatedAt: "2026-12-14T10:00:00.000Z",
      summary: "Magnitude 5.4 earthquake near Dingxi, China.",
      sources: [{ label: "USGS event page", url: "https://earthquake.usgs.gov/event/us7000u61t" }],
      score: 0.9,
    },
  ],
  topIssues: [
    {
      id: "issue:usgs:us7000u61t",
      title: "M 5.4 - 73 km ENE of Dingxi, China",
      summary: "Magnitude 5.4 earthquake near Dingxi, China.",
      category: "earthquake",
      region: "asia",
      reason: "Magnitude 5.4.",
      score: 0.9,
      latestAt: "2026-12-14T10:00:00.000Z",
      incidentIds: ["usgs:us7000u61t"],
      sources: [{ label: "USGS event page", url: "https://earthquake.usgs.gov/event/us7000u61t" }],
    },
  ],
  sources: [
    {
      id: "usgs",
      label: "USGS significant earthquakes",
      status: "ok",
      message: "2 events.",
      checkedAt: "2026-12-17T12:00:00.000Z",
    },
  ],
};

describe("buildIncidentsExportJson", () => {
  it("excludes private notes by default", () => {
    const state = { ...emptyState(), notes: { "usgs:us7000u61t": "secret" } };
    const data = buildIncidentsExportJson(feed, state);
    expect(data.notes).toBeUndefined();
  });

  it("includes notes only when opted in", () => {
    const state = { ...emptyState(), notes: { "usgs:us7000u61t": "secret" } };
    const data = buildIncidentsExportJson(feed, state, { includeNotes: true });
    expect(data.notes).toEqual({ "usgs:us7000u61t": "secret" });
  });

  it("carries the timeline and top issues", () => {
    const data = buildIncidentsExportJson(feed, emptyState());
    expect(Array.isArray(data.incidents)).toBe(true);
    expect(Array.isArray(data.topIssues)).toBe(true);
    expect((data.topIssues as unknown[]).length).toBe(1);
  });
});

describe("buildIncidentsHtml", () => {
  it("is self-contained with no scripts, stylesheets or external resources", () => {
    const html = buildIncidentsHtml(feed, emptyState());
    expect(html).toContain("<!doctype html>");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<link");
    expect(html).not.toContain("src=");
    expect(html).not.toContain("http://");
  });

  it("escapes user-origin text", () => {
    const state = { ...emptyState(), notes: { "usgs:us7000u61t": "drop <table> & run" } };
    const html = buildIncidentsHtml(feed, state, { includeNotes: true });
    expect(html).toContain("drop &lt;table&gt; &amp; run");
    expect(html).not.toContain("drop <table>");
  });

  it("excludes notes unless opted in", () => {
    const state = { ...emptyState(), notes: { "usgs:us7000u61t": "secret" } };
    expect(buildIncidentsHtml(feed, state)).not.toContain("secret");
    expect(buildIncidentsHtml(feed, state, { includeNotes: true })).toContain("secret");
  });
});

describe("history in exports", () => {
  it("lists previously-seen incidents separately with a last-seen time", () => {
    const state = {
      ...emptyState(),
      history: {
        "eonet:gone": {
          incident: { ...feed.incidents[0], id: "eonet:gone", title: "Old flood" },
          lastSeenAt: "2026-12-16T09:00:00.000Z",
        },
      },
    };
    const data = buildIncidentsExportJson(feed, state);
    const history = data.history as Array<Record<string, unknown>>;
    expect(history).toHaveLength(1);
    expect(history[0].id).toBe("eonet:gone");
    expect(history[0].status).toBe("previously seen");
    expect(history[0].lastSeenAt).toBe("2026-12-16T09:00:00.000Z");
  });

  it("includes a previously-seen section in HTML and keeps notes opt-in", () => {
    const state = {
      ...emptyState(),
      notes: { "eonet:gone": "secret" },
      history: {
        "eonet:gone": {
          incident: { ...feed.incidents[0], id: "eonet:gone", title: "Old flood" },
          lastSeenAt: "2026-12-16T09:00:00.000Z",
        },
      },
    };
    const html = buildIncidentsHtml(feed, state);
    expect(html).toContain("Previously seen");
    expect(html).toContain("Old flood");
    expect(html).not.toContain("secret");
    expect(buildIncidentsHtml(feed, state, { includeNotes: true })).toContain("secret");
  });

  it("shows the affected count for power outages", () => {
    const powerFeed: IncidentsFeed = {
      ...feed,
      incidents: [
        {
          ...feed.incidents[0],
          id: "ukpn:INCD-1",
          category: "power-outage",
          affected: 46,
        },
      ],
    };
    const data = buildIncidentsExportJson(powerFeed, emptyState());
    const incidents = data.incidents as Array<Record<string, unknown>>;
    expect(incidents[0].affected).toBe(46);
  });
});
