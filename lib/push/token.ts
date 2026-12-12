/** Hex APNs device token (32–200 chars). Client-safe — no secrets. */
const PUSH_TOKEN_RE = /^[0-9a-fA-F]{32,200}$/;

export function isValidPushToken(token: string): boolean {
  return PUSH_TOKEN_RE.test(token);
}

export function normalisePushToken(token: string): string {
  return token.trim().toLowerCase();
}