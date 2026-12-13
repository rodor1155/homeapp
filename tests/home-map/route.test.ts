import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOME_MAP_COORD_DECIMALS, roundCoord } from "@/lib/home-map";

/* GET /api/home-map: signed-in callers may only stitch their household home;
   token auth is scoped by HMAC lat/lng. Cache misses also hit durable stitch
   caps (mocked here). */

const HOME_LAT = 51.501;
const HOME_LNG = -0.125;
const OTHER_LAT = 52.2;
const OTHER_LNG = 0.1;
const TEST_SECRET = "test-home-map-signing-secret";

const h = vi.hoisted(() => ({
  getUser: vi.fn(),
  membershipProperty: {
    id: "prop-1",
    address: "10 Downing St\nLondon SW1A 2AA",
    type: null,
    year_built: null,
    created_at: "2025-01-01T00:00:00Z",
  },
  resolveHomeCoordinates: vi.fn(async () => ({
    latitude: HOME_LAT,
    longitude: HOME_LNG,
  })),
  consumeStitch: vi.fn<
    (userId: string | null) => Promise<"ok" | "user_limit" | "global_limit">
  >(async () => "ok"),
  stitchCacheGet: vi.fn(() => undefined as Buffer | undefined),
  coalesce: vi.fn<(key: string, stitch: () => Promise<Buffer>) => Promise<Buffer>>(
    async () => Buffer.from("fake-png-bytes")
  ),
}));

vi.mock("@/lib/supabase-server", () => ({
  createClient: async () => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({
        data: {
          households: {
            properties: [h.membershipProperty],
          },
        },
        error: null,
      }),
    };
    return { auth: { getUser: h.getUser }, from: () => chain };
  },
}));

vi.mock("@/lib/home-map", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/home-map")>();
  return {
    ...actual,
    resolveHomeCoordinates: h.resolveHomeCoordinates,
  };
});

vi.mock("@/lib/home-map-quota", () => ({
  consumeHomeMapStitch: (userId: string | null) => h.consumeStitch(userId),
}));

vi.mock("@/lib/home-map-stitch-cache", () => ({
  homeMapStitchCacheGet: () => h.stitchCacheGet(),
  homeMapStitchCacheSet: vi.fn(),
  coalesceHomeMapStitch: (key: string, stitch: () => Promise<Buffer>) =>
    h.coalesce(key, stitch),
}));

type Route = typeof import("@/app/api/home-map/route");
let route: Route;

async function coldStart(): Promise<Route> {
  vi.resetModules();
  process.env.HOME_MAP_SIGNING_SECRET = TEST_SECRET;
  return import("@/app/api/home-map/route");
}

function mintToken(lat: number, lng: number): string {
  const exp = Math.floor((Date.now() + 3_600_000) / 1000);
  const payload = `${lat.toFixed(HOME_MAP_COORD_DECIMALS)}:${lng.toFixed(HOME_MAP_COORD_DECIMALS)}:${exp}`;
  const sig = createHmac("sha256", TEST_SECRET).update(payload).digest("base64url");
  return `${exp}.${sig}`;
}

function get(params: {
  lat: number;
  lng: number;
  style?: "light" | "dark";
  t?: string;
}) {
  const qs = new URLSearchParams({
    lat: params.lat.toFixed(HOME_MAP_COORD_DECIMALS),
    lng: params.lng.toFixed(HOME_MAP_COORD_DECIMALS),
    style: params.style ?? "light",
  });
  if (params.t) qs.set("t", params.t);
  return route.GET(new Request(`https://homeapp.test/api/home-map?${qs.toString()}`));
}

beforeEach(async () => {
  h.consumeStitch.mockClear();
  h.coalesce.mockClear();
  h.stitchCacheGet.mockReturnValue(undefined);
  h.resolveHomeCoordinates.mockResolvedValue({
    latitude: HOME_LAT,
    longitude: HOME_LNG,
  });
  h.getUser.mockResolvedValue({
    data: { user: { id: "user-1", email: "a@example.com" } },
  });
  route = await coldStart();
});

afterEach(() => {
  delete process.env.HOME_MAP_SIGNING_SECRET;
});

describe("GET /api/home-map", () => {
  it("returns 401 when unsigned and no valid token", async () => {
    h.getUser.mockResolvedValue({ data: { user: null } });
    const res = await get({ lat: HOME_LAT, lng: HOME_LNG });
    expect(res.status).toBe(401);
  });

  it("returns 403 when signed in but coordinates are not the household home", async () => {
    const res = await get({ lat: OTHER_LAT, lng: OTHER_LNG });
    expect(res.status).toBe(403);
    expect(h.coalesce).not.toHaveBeenCalled();
  });

  it("stitches when signed in at the household home", async () => {
    const res = await get({ lat: roundCoord(HOME_LAT), lng: roundCoord(HOME_LNG) });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(h.consumeStitch).toHaveBeenCalledWith("user-1");
    expect(h.coalesce).toHaveBeenCalled();
  });

  it("allows a valid token without a session", async () => {
    h.getUser.mockResolvedValue({ data: { user: null } });
    const lat = roundCoord(HOME_LAT);
    const lng = roundCoord(HOME_LNG);
    const res = await get({ lat, lng, t: mintToken(lat, lng) });
    expect(res.status).toBe(200);
    expect(h.consumeStitch).toHaveBeenCalledWith(null);
  });

  it("skips durable stitch quota on PNG cache hit", async () => {
    h.stitchCacheGet.mockReturnValue(Buffer.from("cached"));
    const res = await get({ lat: roundCoord(HOME_LAT), lng: roundCoord(HOME_LNG) });
    expect(res.status).toBe(200);
    expect(h.consumeStitch).not.toHaveBeenCalled();
    expect(h.coalesce).not.toHaveBeenCalled();
  });

  it("returns 429 when the daily stitch cap is exhausted", async () => {
    h.consumeStitch.mockResolvedValue("user_limit");
    const res = await get({ lat: roundCoord(HOME_LAT), lng: roundCoord(HOME_LNG) });
    expect(res.status).toBe(429);
    expect(h.coalesce).not.toHaveBeenCalled();
  });
});