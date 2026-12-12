"use client";

import { useEffect } from "react";
import { clearCalendarSessionCache } from "@/lib/clear-calendar-session-cache";
import { clearOfflineCache } from "@/lib/clear-offline-cache";

/** Belt-and-braces: a signed-out visitor must not keep cached signed-in pages or calendar payloads. */
export default function ClearOfflineCacheOnMount() {
  useEffect(() => {
    clearCalendarSessionCache();
    void clearOfflineCache();
  }, []);

  return null;
}
