import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Property } from "@/lib/household";
import { homeMapCoordsMatch, resolveHomeCoordinates } from "@/lib/home-map";
import { cacheGet, cacheSet } from "@/lib/rate-limit";

const MEMBERSHIP_SELECT =
  "households(id, name, locale, properties(id, address, type, year_built, created_at))";

type MembershipRow = {
  households: {
    properties: (Property & { created_at: string })[] | null;
  } | null;
};

function oldestProperty(
  properties: (Property & { created_at: string })[] | null | undefined
): Property | null {
  let oldest: (Property & { created_at: string }) | null = null;
  for (const p of properties ?? []) {
    if (!oldest || p.created_at < oldest.created_at) oldest = p;
  }
  if (!oldest) return null;
  return {
    id: oldest.id,
    address: oldest.address,
    type: oldest.type,
    year_built: oldest.year_built,
  };
}

async function loadOldestProperty(
  supabase: SupabaseClient,
  userId: string
): Promise<Property | null> {
  const { data } = await supabase
    .from("household_members")
    .select(MEMBERSHIP_SELECT)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const row = (data as MembershipRow | null) ?? null;
  return oldestProperty(row?.households?.properties);
}

/**
 * Session-auth path only: rounded lat/lng must match the active household's
 * oldest property after the same geocode resolveHomeCoordinates uses on Home.
 */
export async function sessionAuthorizesHomeMapCoords(
  supabase: SupabaseClient,
  userId: string,
  lat: number,
  lng: number
): Promise<boolean> {
  const property = await loadOldestProperty(supabase, userId);
  if (!property?.address.trim()) return false;

  const cacheKey = `home-map:placed:${property.id}`;
  let placed = cacheGet<{ latitude: number; longitude: number }>(cacheKey);
  if (!placed) {
    const resolved = await resolveHomeCoordinates(property.address);
    if (!resolved) return false;
    placed = resolved;
    cacheSet(cacheKey, placed, 86_400_000);
  }

  return homeMapCoordsMatch(lat, lng, placed);
}