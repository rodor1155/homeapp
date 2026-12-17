import { NextResponse } from "next/server";
import { getEntitlements } from "@/lib/billing";
import { isFullServiceEntitled, FULL_SERVICE_MESSAGE } from "@/lib/emergency-alerts/entitlement";
import { cacheGet, cacheSet, takeToken } from "@/lib/rate-limit";
import { loadForecast } from "@/lib/emergency-alerts/forecast";
import { DEFAULT_LOCATION_ID, locationById, locationByIdStrict } from "@/lib/emergency-alerts/locations";
import type { ForecastResult } from "@/lib/emergency-alerts/types";
import { queryActiveMembership } from "@/lib/household";
import { createClient } from "@/lib/supabase-server";

// Fetches the commercial Open-Meteo forecast, so it runs on Node only.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* 48-hour local forecast for a coarse area. Signed-in only, gated on an
   existing paid household before any cache, rate-limit or fetch, then a
   per-user throttle and a shared one-hour cache keyed by the canonical area —
   every household looking at the same area reuses one forecast rather than
   each calling the metered commercial endpoint. The key itself never leaves
   the server. The area is canonicalised before the cache key; an unknown area
   is rejected, never silently served as London. */

const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60_000;
const CACHE_TTL_MS = 60 * 60 * 1000; // at least an hour, per the spec

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  // The household comes only from the signed-in user's membership — never from
  // the request — and the paid gate runs before the cache is even consulted.
  const { data: membership } = await queryActiveMembership(supabase, user.id);
  if (!membership) {
    return NextResponse.json(
      { error: "Join or set up a household first." },
      { status: 403 },
    );
  }

  const entitlements = await getEntitlements(membership.household_id, {
    userEmail: user.email,
  });
  if (!isFullServiceEntitled(entitlements)) {
    return NextResponse.json(
      { error: FULL_SERVICE_MESSAGE, code: "upgrade_required" },
      { status: 402 },
    );
  }

  const rawArea = new URL(request.url).searchParams.get("area");
  const location = rawArea
    ? locationByIdStrict(rawArea)
    : locationById(DEFAULT_LOCATION_ID);
  if (!location) {
    return NextResponse.json({ error: "Unknown area." }, { status: 400 });
  }

  const cacheKey = `emergency-forecast:${location.id}`;
  const cached = cacheGet<ForecastResult>(cacheKey);
  if (cached) {
    return NextResponse.json(cached);
  }

  if (
    !takeToken(`emergency-forecast:user:${user.id}`, {
      limit: RATE_LIMIT,
      windowMs: RATE_WINDOW_MS,
    })
  ) {
    return NextResponse.json(
      { error: "That's enough refreshes for now — try again in a minute." },
      { status: 429 },
    );
  }

  const result = await loadForecast(location);
  // Cache the ok and unconfigured states too (the absence of a key is stable
  // for a given deployment), but never a transient provider failure.
  if (result.status !== "unavailable") {
    cacheSet(cacheKey, result, CACHE_TTL_MS);
  }
  return NextResponse.json(result);
}
