import "server-only";

import { createAdminClient } from "@/lib/supabase-admin";

/* Durable daily cap for OSM tile stitches (/api/home-map cache misses).
 * In-process takeToken() blunts bursts per isolate; this survives cold starts. */

export const DEFAULT_HOME_MAP_USER_DAILY_LIMIT = 80;
export const DEFAULT_HOME_MAP_GLOBAL_DAILY_LIMIT = 5_000;

export type HomeMapQuotaResult = "ok" | "user_limit" | "global_limit" | "unavailable";

function positiveIntFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function homeMapDailyLimits(): { user: number; global: number } {
  return {
    user: positiveIntFromEnv(
      "HOME_MAP_STITCH_USER_DAILY_LIMIT",
      DEFAULT_HOME_MAP_USER_DAILY_LIMIT
    ),
    global: positiveIntFromEnv(
      "HOME_MAP_STITCH_GLOBAL_DAILY_LIMIT",
      DEFAULT_HOME_MAP_GLOBAL_DAILY_LIMIT
    ),
  };
}

/** Counts one stitch on cache miss. Pass null userId for token-auth requests (global only). */
export async function consumeHomeMapStitch(
  userId: string | null
): Promise<HomeMapQuotaResult> {
  const limits = homeMapDailyLimits();
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("consume_home_map_stitch", {
      p_user_id: userId,
      p_user_limit: limits.user,
      p_global_limit: limits.global,
    });
    if (error) {
      console.error("[home-map] daily stitch cap check failed", error.message);
      return "unavailable";
    }
    if (data === "ok" || data === "user_limit" || data === "global_limit") return data;
    console.error("[home-map] daily stitch cap check returned", data);
    return "unavailable";
  } catch (error) {
    console.error("[home-map] daily stitch cap check threw", error);
    return "unavailable";
  }
}