import {
  calendarCacheStorageKeyPrefix,
  calendarFeedSessionStorageKeyPrefix,
} from "@/lib/calendar-window";

/** True for sessionStorage keys that hold calendar window payloads or inbound feed drafts. */
export function isCalendarSessionStorageKey(key: string): boolean {
  return (
    key.startsWith(calendarCacheStorageKeyPrefix()) ||
    key.startsWith(calendarFeedSessionStorageKeyPrefix())
  );
}

/** Remove Hearth calendar session mirrors only — not view mode, native oauth dedupe, or appstore sync. */
export function clearCalendarSessionCache(): void {
  if (typeof window === "undefined" || typeof sessionStorage === "undefined") {
    return;
  }
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key && isCalendarSessionStorageKey(key)) toRemove.push(key);
    }
    for (const key of toRemove) sessionStorage.removeItem(key);
  } catch {
    /* quota or private mode */
  }
}