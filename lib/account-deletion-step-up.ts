/** Client-safe step-up rules for Settings account deletion (Muse H5). */

export const DELETION_RECENT_AUTH_MS = 20 * 60 * 1000;

export type AuthIdentity = {
  provider?: string;
};

const OAUTH_PROVIDERS = new Set(["google", "apple"]);

export function identityProviders(
  identities: AuthIdentity[] | null | undefined
): string[] {
  const out = new Set<string>();
  for (const identity of identities ?? []) {
    const provider = identity.provider?.trim().toLowerCase();
    if (provider) out.add(provider);
  }
  return [...out];
}

/** Password re-entry when the account can sign in with email + password. */
export function requiresPasswordStepUp(
  identities: AuthIdentity[] | null | undefined
): boolean {
  const providers = identityProviders(identities);
  if (!providers.includes("email")) return false;
  // Linked OAuth-only accounts still have an email identity in Supabase; if
  // Google or Apple is present, recent sign-in is enough — no password field.
  return !providers.some((p) => OAUTH_PROVIDERS.has(p));
}

export function isRecentSignIn(
  lastSignInAt: string | null | undefined,
  now: Date = new Date(),
  maxAgeMs: number = DELETION_RECENT_AUTH_MS
): boolean {
  if (!lastSignInAt) return false;
  const at = Date.parse(lastSignInAt);
  if (Number.isNaN(at)) return false;
  return now.getTime() - at <= maxAgeMs;
}

export const STALE_SIGN_IN_DELETION_MESSAGE =
  "For your security, sign out and sign in again, then retry deleting your account.";

export const PASSWORD_REQUIRED_DELETION_MESSAGE =
  "Enter your current password to confirm account deletion.";

export const PASSWORD_WRONG_DELETION_MESSAGE =
  "That password does not match this account.";

export type DeletionStepUpInput = {
  lastSignInAt: string | null | undefined;
  identities: AuthIdentity[] | null | undefined;
  password?: string;
  now?: Date;
};

/** Returns an error message when step-up is not satisfied; otherwise null. */
export function deletionStepUpError(input: DeletionStepUpInput): string | null {
  if (!isRecentSignIn(input.lastSignInAt, input.now)) {
    return STALE_SIGN_IN_DELETION_MESSAGE;
  }
  if (requiresPasswordStepUp(input.identities)) {
    const password = input.password?.trim() ?? "";
    if (!password) return PASSWORD_REQUIRED_DELETION_MESSAGE;
  }
  return null;
}

export type AppleFollowUpKind = "apple" | "session";

/** Query keys for optional follow-up copy on /account-deleted (not legal pages). */
export function accountDeletedFollowUpQuery(
  apple: { action: string } | null | undefined,
  sessionCleared: boolean
): string | null {
  const params = new URLSearchParams();
  if (
    apple &&
    (apple.action === "failed" ||
      apple.action === "no_token" ||
      apple.action === "not_configured")
  ) {
    params.set("followup", "apple");
  }
  if (!sessionCleared) {
    params.set("session", "uncleared");
  }
  const qs = params.toString();
  return qs ? `?${qs}` : null;
}