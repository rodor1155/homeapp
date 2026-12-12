import { clearCalendarSessionCache } from "@/lib/clear-calendar-session-cache";
import { clearOfflineCache } from "@/lib/clear-offline-cache";

export function isSignOutResponse(res: Response): boolean {
  return (
    res.status === 303 ||
    res.status === 302 ||
    res.status === 0 ||
    res.type === "opaqueredirect"
  );
}

export type PostSignOutResult =
  | { status: "signed-out"; response: Response }
  | { status: "failed" };

/** POST /auth/sign-out without following the redirect (caller clears caches only on success). */
export async function postSignOut(
  fetchImpl: typeof fetch = fetch
): Promise<PostSignOutResult> {
  try {
    const response = await fetchImpl("/auth/sign-out", {
      method: "POST",
      credentials: "include",
      redirect: "manual",
    });
    return isSignOutResponse(response)
      ? { status: "signed-out", response }
      : { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}

export async function clearClientCachesAfterSignOut(): Promise<void> {
  clearCalendarSessionCache();
  await clearOfflineCache();
}

export function signOutRedirectUrl(res: Response, origin: string): string {
  const location = res.headers.get("Location");
  if (location) {
    try {
      return new URL(location, origin).href;
    } catch {
      /* fall through */
    }
  }
  return new URL("/sign-in", origin).href;
}