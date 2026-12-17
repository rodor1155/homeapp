/*
 * Hearth — emergency plan storage.
 *
 * The only persistence the emergency plan has: window.localStorage, scoped by
 * household AND user. No database writes, no cookies, nothing leaves the
 * device. When storage is unavailable (private mode, a native WebView that
 * blocks it, a thrown SecurityError), the plan still works in memory for the
 * session and the UI says so — there is no data loss beyond "not remembered".
 */

import {
  emptyPlan,
  sanitisePlan,
  storageKey,
  type EmergencyPlan,
} from "@/lib/emergency-plan";

export type LoadResult = {
  plan: EmergencyPlan;
  /** False when localStorage is unavailable — the plan then lives in memory only. */
  storageOk: boolean;
};

function storageUnavailable(): boolean {
  return typeof window === "undefined" || typeof window.localStorage === "undefined";
}

/**
 * True when localStorage can actually be written. Writes a probe key so a
 * disabled/throw-on-write store is detected, not just a missing one.
 */
export function canUseLocalStorage(): boolean {
  if (storageUnavailable()) return false;
  try {
    const probe = "hearth.emergency-plan.probe";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

export function loadPlan(householdId: string, userId: string): LoadResult {
  if (storageUnavailable()) {
    return { plan: emptyPlan(), storageOk: false };
  }

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(storageKey(householdId, userId));
  } catch {
    return { plan: emptyPlan(), storageOk: false };
  }

  if (raw == null) {
    return { plan: emptyPlan(), storageOk: true };
  }

  try {
    return { plan: sanitisePlan(JSON.parse(raw) as unknown), storageOk: true };
  } catch {
    // A corrupt value is treated as "no plan yet", not an error.
    return { plan: emptyPlan(), storageOk: true };
  }
}

export function savePlan(
  householdId: string,
  userId: string,
  plan: EmergencyPlan,
): boolean {
  if (storageUnavailable()) return false;
  try {
    const clean = sanitisePlan(plan);
    window.localStorage.setItem(
      storageKey(householdId, userId),
      JSON.stringify(clean),
    );
    return true;
  } catch {
    return false;
  }
}
