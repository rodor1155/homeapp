import "server-only";

import type { ApnsDeliverFn } from "@/lib/push/apns-types";

const JWT_TTL_MS = 50 * 60 * 1000;

let cachedJwt: { token: string; expiresAt: number } | null = null;
let deliverOverride: ApnsDeliverFn | null = null;

function assertTestEnv(action: string): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error(`${action} is only available when NODE_ENV=test`);
  }
}

export function getCachedApnsJwt(nowMs: number): { token: string; expiresAt: number } | null {
  if (cachedJwt && cachedJwt.expiresAt > nowMs) {
    return cachedJwt;
  }
  return null;
}

export function setCachedApnsJwt(token: string, expiresAt: number): void {
  cachedJwt = { token, expiresAt };
}

export function resetApnsJwtCacheForTests(): void {
  assertTestEnv("resetApnsJwtCacheForTests");
  cachedJwt = null;
}

export function getApnsDeliverOverride(): ApnsDeliverFn | null {
  return deliverOverride;
}

export function setApnsDeliverForTests(fn: ApnsDeliverFn | null): void {
  assertTestEnv("setApnsDeliverForTests");
  deliverOverride = fn;
}

export { JWT_TTL_MS };