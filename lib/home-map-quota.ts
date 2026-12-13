import "server-only";

import { createAdminClient } from "@/lib/supabase-admin";

/* Durable daily cap for OSM tile stitches (/api/home-map cache misses).
 * In-process takeToken() blunts bursts per isolate; Postgres counts survive
 * cold starts. When consume_home_map_stitch is missing or errors, fall back to
 * per-isolate UTC-day counters (same limits) — see residual note on
 * consumeHomeMapStitch(). */

export const DEFAULT_HOME_MAP_USER_DAILY_LIMIT = 80;
export const DEFAULT_HOME_MAP_GLOBAL_DAILY_LIMIT = 5_000;

export type HomeMapQuotaResult = "ok" | "user_limit" | "global_limit" | "unavailable";

const LOCAL_RETENTION_DAYS = 3;

const localDailyCounts = new Map<string, number>();

function utcUsageDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

function pruneLocalDailyCounts(currentDay: string): void {
  const cutoff = new Date(`${currentDay}T00:00:00.000Z`).getTime();
  const minMs = cutoff - LOCAL_RETENTION_DAYS * 86_400_000;
  for (const key of localDailyCounts.keys()) {
    const day = key.slice(0, 10);
    const dayMs = new Date(`${day}T00:00:00.000Z`).getTime();
    if (dayMs < minMs) localDailyCounts.delete(key);
  }
}

function localCountKey(day: string, subject: string): string {
  return `${day}:${subject}`;
}

/**
 * Per-isolate UTC-day stitch budget when Postgres is unavailable. Does not
 * coordinate across serverless instances — durable RPC is preferred.
 */
export function consumeLocalHomeMapStitch(
  userId: string | null,
  limits: { user: number; global: number },
  now = Date.now()
): Exclude<HomeMapQuotaResult, "unavailable"> {
  const day = utcUsageDay(now);
  pruneLocalDailyCounts(day);

  const globalKey = localCountKey(day, "*");
  const globalCount = localDailyCounts.get(globalKey) ?? 0;
  if (globalCount >= limits.global) return "global_limit";

  if (userId) {
    const userKey = localCountKey(day, userId);
    const userCount = localDailyCounts.get(userKey) ?? 0;
    if (userCount >= limits.user) return "user_limit";
    localDailyCounts.set(userKey, userCount + 1);
  }

  localDailyCounts.set(globalKey, globalCount + 1);
  return "ok";
}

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

/**
 * Counts one stitch on cache miss. Pass null userId for token-auth requests
 * (global durable cap only). Residual: when Postgres is unavailable, enforces
 * the same limits per isolate only — deploy + apply migration
 * 20261213100000_home_map_stitch_daily_usage.sql for app-wide caps.
 */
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
      console.error(
        "[home-map] daily stitch cap check failed; using local isolate budget",
        error.message
      );
      return consumeLocalHomeMapStitch(userId, limits);
    }
    if (data === "ok" || data === "user_limit" || data === "global_limit") return data;
    console.error("[home-map] daily stitch cap check returned", data);
    return consumeLocalHomeMapStitch(userId, limits);
  } catch (error) {
    console.error("[home-map] daily stitch cap check threw; using local isolate budget", error);
    return consumeLocalHomeMapStitch(userId, limits);
  }
}

/** @internal Vitest only — clears the local fallback counters. */
export function clearHomeMapStitchLocalQuotaForTests(): void {
  localDailyCounts.clear();
}