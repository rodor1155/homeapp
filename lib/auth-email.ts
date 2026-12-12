import type { User } from "@supabase/supabase-js";

/** Shown when a signed-in user must confirm email before accepting an invite. */
export const INVITE_CONFIRM_EMAIL_ERROR =
  "Confirm your email address before accepting an invitation. Check your inbox for the confirmation link, then return here and sign in again.";

/** True when Supabase has marked the account email as confirmed (OAuth included). */
export function isEmailVerified(user: Pick<User, "email_confirmed_at">): boolean {
  return user.email_confirmed_at != null;
}

/**
 * Lowercase verified email for invite matching, or null when unverified or missing.
 */
export function verifiedEmail(
  user: Pick<User, "email" | "email_confirmed_at">
): string | null {
  if (!isEmailVerified(user)) return null;
  const email = user.email?.trim().toLowerCase();
  return email || null;
}