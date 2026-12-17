import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Entitlements } from "@/lib/billing";
import { FULL_SERVICE_MESSAGE } from "@/lib/emergency-alerts/entitlement";
import * as alertsRoute from "@/app/api/emergency/alerts/route";
import * as forecastRoute from "@/app/api/emergency/alerts/forecast/route";

/* The paid gate on both metered routes: sign-in, household from the signed-in
   user's membership (never the request), then entitlements before any cache,
   rate-limit or upstream fetch. The real `isFullServiceEntitled` decides; only
   `getEntitlements` is stubbed to exercise each shape it can report. */

const USER_ID = "user-1";
const EMAIL = "someone@example.com";
const HOUSEHOLD = "membership-household";

const h = vi.hoisted(() => ({
  getUser: vi.fn(),
  queryActiveMembership: vi.fn(),
  getEntitlements: vi.fn(),
  loadAlerts: vi.fn(),
  loadForecast: vi.fn(),
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
  takeToken: vi.fn(),
}));

vi.mock("@/lib/supabase-server", () => ({
  createClient: async () => ({ auth: { getUser: h.getUser } }),
}));

vi.mock("@/lib/household", () => ({
  queryActiveMembership: (supabase: unknown, userId: string) =>
    h.queryActiveMembership(supabase, userId),
}));

vi.mock("@/lib/billing", () => ({
  getEntitlements: (householdId: string, options: unknown) =>
    h.getEntitlements(householdId, options),
}));

vi.mock("@/lib/emergency-alerts/sources", () => ({
  loadAlerts: (location: unknown, fetchImpl?: unknown) =>
    h.loadAlerts(location, fetchImpl),
}));

vi.mock("@/lib/emergency-alerts/forecast", () => ({
  loadForecast: (location: unknown, fetchImpl?: unknown) =>
    h.loadForecast(location, fetchImpl),
}));

vi.mock("@/lib/rate-limit", () => ({
  cacheGet: (key: string) => h.cacheGet(key),
  cacheSet: (key: string, value: unknown, ttlMs: number) =>
    h.cacheSet(key, value, ttlMs),
  takeToken: (key: string, options: unknown) => h.takeToken(key, options),
}));

function ent(overrides: Partial<Entitlements> = {}): Entitlements {
  return {
    plan: "free",
    canExport: false,
    canInvite: false,
    canAddFamilyDates: false,
    hasDocumentVault: false,
    renewalLimit: 5,
    activeSubscription: false,
    source: "none",
    appStoreAccessEndsAt: null,
    appStoreAutoRenew: null,
    ...overrides,
  };
}

function request(url: string): Request {
  return new Request(`https://homeapp.test${url}`);
}

const ROUTES = [
  {
    name: "GET /api/emergency/alerts",
    GET: alertsRoute.GET,
    loader: () => h.loadAlerts,
  },
  {
    name: "GET /api/emergency/alerts/forecast",
    GET: forecastRoute.GET,
    loader: () => h.loadForecast,
  },
] as const;

describe.each(ROUTES)("$name", ({ GET, loader }) => {
  beforeEach(() => {
    h.getUser.mockResolvedValue({
      data: { user: { id: USER_ID, email: EMAIL } },
    });
    h.queryActiveMembership.mockResolvedValue({
      data: { household_id: HOUSEHOLD, role: "owner" },
      error: null,
    });
    h.getEntitlements.mockResolvedValue(ent({ plan: "paid", source: "stripe" }));
    h.loadAlerts.mockResolvedValue({ ok: true });
    h.loadForecast.mockResolvedValue({ ok: true });
    h.cacheGet.mockReturnValue(undefined);
    h.takeToken.mockReturnValue(true);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when signed out, before anything else runs", async () => {
    h.getUser.mockResolvedValue({ data: { user: null } });

    const res = await GET(request("/api/emergency/alerts?area=london"));

    expect(res.status).toBe(401);
    expect(h.queryActiveMembership).not.toHaveBeenCalled();
    expect(h.getEntitlements).not.toHaveBeenCalled();
    expect(loader()).not.toHaveBeenCalled();
    expect(h.cacheGet).not.toHaveBeenCalled();
    expect(h.takeToken).not.toHaveBeenCalled();
  });

  it("returns 403 when the signed-in user has no active membership", async () => {
    h.queryActiveMembership.mockResolvedValue({ data: null, error: null });

    const res = await GET(request("/api/emergency/alerts?area=london"));

    expect(res.status).toBe(403);
    expect(h.getEntitlements).not.toHaveBeenCalled();
    expect(loader()).not.toHaveBeenCalled();
  });

  it("resolves the household from the membership, never from the request", async () => {
    const res = await GET(
      request("/api/emergency/alerts?area=surrey&household=attacker-household")
    );

    expect(res.status).toBe(200);
    expect(h.queryActiveMembership).toHaveBeenCalledWith(expect.anything(), USER_ID);
    expect(h.getEntitlements).toHaveBeenCalledWith(HOUSEHOLD, {
      userEmail: EMAIL,
    });
    expect(loader()).toHaveBeenCalled();
  });

  it.each([
    ["an active/trialing Stripe subscription", "stripe"],
    ["an active App Store subscription", "app_store"],
    ["the App Review demo account", "review_demo"],
  ] as const)("lets %s reach the upstream loader", async (_label, source) => {
    h.getEntitlements.mockResolvedValue(ent({ plan: "paid", source }));

    const res = await GET(request("/api/emergency/alerts?area=london"));

    expect(res.status).toBe(200);
    expect(loader()).toHaveBeenCalled();
  });

  it("returns 402 for a free household without touching cache, rate-limit or loader", async () => {
    h.getEntitlements.mockResolvedValue(ent({ plan: "free", source: "none" }));

    const res = await GET(request("/api/emergency/alerts?area=london"));

    expect(res.status).toBe(402);
    await expect(res.json()).resolves.toMatchObject({
      error: FULL_SERVICE_MESSAGE,
      code: "upgrade_required",
    });
    expect(h.cacheGet).not.toHaveBeenCalled();
    expect(h.takeToken).not.toHaveBeenCalled();
    expect(loader()).not.toHaveBeenCalled();
  });

  it("returns 402 for unconfigured billing", async () => {
    h.getEntitlements.mockResolvedValue(ent({ plan: "paid", source: "unconfigured" }));

    const res = await GET(request("/api/emergency/alerts?area=london"));

    expect(res.status).toBe(402);
    expect(h.cacheGet).not.toHaveBeenCalled();
    expect(loader()).not.toHaveBeenCalled();
  });
});
