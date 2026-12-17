import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EonetResponse } from "@/lib/emergency-incidents/normalise";
import type { UsgsResponse } from "@/lib/emergency-incidents/normalise";

/* getIncidentsFeed() orchestrates two independent providers. Nothing here
   reaches the network: both fetch functions are fakes, so a "cold start" via
   vi.resetModules() also resets the in-process cache the same way a fresh
   serverless isolate would. */

const h = vi.hoisted(() => ({
  usgs: vi.fn(),
  eonet: vi.fn(),
}));

vi.mock("@/lib/emergency-incidents/fetch", () => ({
  fetchUsgsSignificant: h.usgs,
  fetchEonetOpenEvents: h.eonet,
}));

const usgs = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("./fixtures/usgs.json", import.meta.url)),
    "utf8",
  ),
) as UsgsResponse;

const eonet = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("./fixtures/eonet.json", import.meta.url)),
    "utf8",
  ),
) as EonetResponse;

type Aggregate = typeof import("@/lib/emergency-incidents/aggregate");

async function coldStart(): Promise<Aggregate> {
  vi.resetModules();
  return import("@/lib/emergency-incidents/aggregate");
}

let aggregate: Aggregate;

beforeEach(async () => {
  h.usgs.mockReset();
  h.eonet.mockReset();
  aggregate = await coldStart();
});

describe("getIncidentsFeed", () => {
  it("returns normalised, de-duplicated incidents when both providers answer", async () => {
    h.usgs.mockResolvedValue(usgs);
    h.eonet.mockResolvedValue(eonet);
    const feed = await aggregate.getIncidentsFeed();
    expect(feed.ok).toBe(true);
    expect(feed.error).toBeNull();
    // 2 USGS + 4 EONET open − 1 shared China quake.
    expect(feed.incidents).toHaveLength(5);
    expect(feed.sources.map((source) => source.status)).toEqual(["ok", "ok"]);
    expect(feed.topIssues.length).toBeGreaterThan(0);
  });

  it("keeps the surviving provider when the other fails, and marks the failure", async () => {
    h.usgs.mockResolvedValue(usgs);
    h.eonet.mockRejectedValue(new Error("NASA EONET timed out"));
    const feed = await aggregate.getIncidentsFeed();
    expect(feed.ok).toBe(true);
    expect(feed.incidents).toHaveLength(2);
    const usgsHealth = feed.sources.find((source) => source.id === "usgs");
    const eonetHealth = feed.sources.find((source) => source.id === "eonet");
    expect(usgsHealth?.status).toBe("ok");
    expect(eonetHealth?.status).toBe("error");
  });

  it("fails closed when every provider is down, without caching the failure", async () => {
    h.usgs.mockRejectedValue(new Error("USGS down"));
    h.eonet.mockRejectedValue(new Error("EONET down"));
    const first = await aggregate.getIncidentsFeed();
    expect(first.ok).toBe(false);
    expect(first.error).toMatch(/unavailable/i);
    expect(first.incidents).toEqual([]);

    // A total failure is not cached: the next call tries the providers again.
    h.usgs.mockResolvedValue(usgs);
    h.eonet.mockResolvedValue(eonet);
    const second = await aggregate.getIncidentsFeed();
    expect(second.ok).toBe(true);
    expect(h.usgs).toHaveBeenCalledTimes(2);
  });

  it("caches a useful answer for the TTL window", async () => {
    h.usgs.mockResolvedValue(usgs);
    h.eonet.mockResolvedValue(eonet);
    await aggregate.getIncidentsFeed();
    await aggregate.getIncidentsFeed();
    expect(h.usgs).toHaveBeenCalledTimes(1);
    expect(h.eonet).toHaveBeenCalledTimes(1);
  });

  it("marks an empty-but-valid provider as empty, not error", async () => {
    h.usgs.mockResolvedValue({ features: [] });
    h.eonet.mockResolvedValue({ events: [] });
    const feed = await aggregate.getIncidentsFeed();
    expect(feed.ok).toBe(true);
    expect(feed.incidents).toEqual([]);
    expect(feed.sources.map((source) => source.status)).toEqual(["empty", "empty"]);
  });
});
