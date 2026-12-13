/**
 * Test-only seam for APNs delivery overrides and JWT cache resets.
 * Production code must not import this module.
 */
import {
  resetApnsJwtCacheForTests as resetJwtCache,
  setApnsDeliverForTests as setDeliverOverride,
} from "@/lib/push/apns-runtime";
import type { ApnsDeliverFn } from "@/lib/push/apns-types";

export function resetApnsJwtCacheForTests(): void {
  resetJwtCache();
}

export function setApnsDeliverForTests(fn: ApnsDeliverFn | null): void {
  setDeliverOverride(fn);
}