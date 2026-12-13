import { describe, expect, it } from "vitest";
import {
  accountDeletedFollowUpQuery,
  deletionStepUpError,
  identityProviders,
  isRecentSignIn,
  requiresPasswordStepUp,
  STALE_SIGN_IN_DELETION_MESSAGE,
} from "@/lib/account-deletion-step-up";

const NOW = new Date("2026-06-15T12:00:00.000Z");

describe("account deletion step-up", () => {
  it("requires a recent sign-in for every provider", () => {
    const recent = new Date(NOW.getTime() - 5 * 60 * 1000).toISOString();
    expect(isRecentSignIn(recent, NOW)).toBe(true);
    expect(
      deletionStepUpError({
        lastSignInAt: recent,
        identities: [{ provider: "google" }],
        now: NOW,
      })
    ).toBeNull();

    const stale = new Date(NOW.getTime() - 21 * 60 * 1000).toISOString();
    expect(isRecentSignIn(stale, NOW)).toBe(false);
    expect(
      deletionStepUpError({
        lastSignInAt: stale,
        identities: [{ provider: "google" }],
        now: NOW,
      })
    ).toBe(STALE_SIGN_IN_DELETION_MESSAGE);
  });

  it("requires password re-entry for email-only accounts", () => {
    const recent = NOW.toISOString();
    expect(requiresPasswordStepUp([{ provider: "email" }])).toBe(true);
    expect(
      deletionStepUpError({
        lastSignInAt: recent,
        identities: [{ provider: "email" }],
        now: NOW,
      })
    ).toMatch(/password/i);

    expect(
      deletionStepUpError({
        lastSignInAt: recent,
        identities: [{ provider: "email" }],
        password: "secret",
        now: NOW,
      })
    ).toBeNull();
  });

  it("does not ask for a password when Google or Apple is linked", () => {
    const recent = NOW.toISOString();
    expect(
      requiresPasswordStepUp([
        { provider: "email" },
        { provider: "google" },
      ])
    ).toBe(false);
    expect(
      deletionStepUpError({
        lastSignInAt: recent,
        identities: [{ provider: "email" }, { provider: "apple" }],
        now: NOW,
      })
    ).toBeNull();
  });

  it("collects identity providers case-insensitively", () => {
    expect(
      identityProviders([{ provider: "Google" }, { provider: "EMAIL" }])
    ).toEqual(expect.arrayContaining(["google", "email"]));
  });
});

describe("account-deleted follow-up query", () => {
  it("flags Apple revocation problems and uncleared sessions", () => {
    expect(
      accountDeletedFollowUpQuery({ action: "revoked" }, true)
    ).toBeNull();
    expect(accountDeletedFollowUpQuery({ action: "failed" }, true)).toBe(
      "?followup=apple"
    );
    expect(accountDeletedFollowUpQuery({ action: "revoked" }, false)).toBe(
      "?session=uncleared"
    );
    expect(accountDeletedFollowUpQuery({ action: "no_token" }, false)).toBe(
      "?followup=apple&session=uncleared"
    );
  });
});