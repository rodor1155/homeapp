import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IncidentsFeed } from "@/lib/emergency-incidents/types";

/* GET /api/emergency/incidents: signed-in only, and the response is whatever
   the server-side aggregator produced — the client never talks to a provider
   directly. The aggregator is a fake here; its fail-closed behaviour is covered
   in aggregate.test.ts. */

const h = vi.hoisted(() => ({
  getUser: vi.fn(),
  getIncidentsFeed: vi.fn(),
}));

vi.mock("@/lib/supabase-server", () => ({
  createClient: async () => ({ auth: { getUser: h.getUser } }),
}));

vi.mock("@/lib/emergency-incidents/aggregate", () => ({
  getIncidentsFeed: h.getIncidentsFeed,
}));

type Route = typeof import("@/app/api/emergency/incidents/route");
let route: Route;

async function coldStart(): Promise<Route> {
  vi.resetModules();
  return import("@/app/api/emergency/incidents/route");
}

const FEED: IncidentsFeed = {
  generatedAt: "2026-12-17T12:00:00.000Z",
  ok: true,
  error: null,
  incidents: [],
  topIssues: [],
  sources: [],
};

beforeEach(async () => {
  h.getUser.mockReset();
  h.getIncidentsFeed.mockReset();
  h.getIncidentsFeed.mockResolvedValue(FEED);
  h.getUser.mockResolvedValue({
    data: { user: { id: "user-1", email: "a@example.com" } },
  });
  route = await coldStart();
});

describe("GET /api/emergency/incidents", () => {
  it("answers 401 when nobody is signed in, before aggregating", async () => {
    h.getUser.mockResolvedValue({ data: { user: null } });
    const response = await route.GET();
    expect(response.status).toBe(401);
    expect(h.getIncidentsFeed).not.toHaveBeenCalled();
  });

  it("returns the feed for a signed-in user", async () => {
    const response = await route.GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(FEED);
    expect(h.getIncidentsFeed).toHaveBeenCalledTimes(1);
  });
});
