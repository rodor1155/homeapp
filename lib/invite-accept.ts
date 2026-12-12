import "server-only";

import type { User } from "@supabase/supabase-js";
import { INVITE_CONFIRM_EMAIL_ERROR, verifiedEmail } from "@/lib/auth-email";

export type InviteAcceptGuard =
  | { ok: true; email: string }
  | { ok: false; error: string };

/** Server gate before any invite accept/decline RPC — uses confirmed email only. */
export function guardInviteAcceptEmail(
  user: User | null | undefined
): InviteAcceptGuard {
  if (!user) {
    return { ok: false, error: "You are not signed in." };
  }
  const email = verifiedEmail(user);
  if (!email) {
    return { ok: false, error: INVITE_CONFIRM_EMAIL_ERROR };
  }
  return { ok: true, email };
}