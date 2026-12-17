import { NextResponse } from "next/server";
import { getEntitlements } from "@/lib/billing";
import { isFullServiceEntitled, FULL_SERVICE_MESSAGE } from "@/lib/emergency-alerts/entitlement";
import { cacheGet, cacheSet, takeToken } from "@/lib/rate-limit";
import { loadAlerts } from "@/lib/emergency-alerts/sources";
import { locationByIdStrict, DEFAULT_LOCATION_ID, locationById } from "@/lib/emergency-alerts/locations";
import type { AlertsPayload } from "@/lib/emergency-alerts/types";
import { queryActiveMembership } from "@/lib/household";
import { createClient } from "@/lib/supabase-server";

// Fetches several official feeds, so it runs on Node and never on the cache.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* Live alerts for an area. Signed-in only (the upstream calls are metered),
   gated on an existing paid household before any cache, rate-limit or fetch,
   then a per-user throttle and a short shared cache per canonical area blunt
   repeat hits. Every source is fetched independently inside loadAlerts, so one
   feed failing never blanks the rest. The area is canonicalised before the
   cache key — an unknown area is rejected, never silently served as London. */

const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;
const CACHE_TTL_MS = 5 * 60 * 1000;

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

  const cacheKey = `emergency-alerts:${location.id}`;
  const cached = cacheGet<AlertsPayload>(cacheKey);
  if (cached) {
    return NextResponse.json(cached);
  }

  if (
    !takeToken(`emergency-alerts:user:${user.id}`, {
      limit: RATE_LIMIT,
      windowMs: RATE_WINDOW_MS,
    })
  ) {
    return NextResponse.json(
      { error: "That's enough refreshes for now — try again in a minute." },
      { status: 429 },
    );
  }

  const payload = await loadAlerts(location);
  cacheSet(cacheKey, payload, CACHE_TTL_MS);
  return NextResponse.json(payload);
}
