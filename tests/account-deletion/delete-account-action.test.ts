import { afterEach, describe, expect, it, vi } from "vitest";

const redirect = vi.fn((path: string) => {
  throw new Error(`REDIRECT:${path}`);
});

vi.mock("next/navigation", () => ({ redirect }));

const getUser = vi.fn();
const signInWithPassword = vi.fn();
const signOut = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createClient: async () => ({
    auth: { getUser, signInWithPassword, signOut },
  }),
}));

const deleteAccountForUser = vi.fn();

vi.mock("@/lib/account-deletion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/account-deletion")>();
  return {
    ...actual,
    deleteAccountForUser,
  };
});

const USER_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const RECENT_SIGN_IN = "2026-06-15T11:55:00.000Z";

function googleUser() {
  return {
    id: USER_ID,
    email: "user@example.com",
    last_sign_in_at: RECENT_SIGN_IN,
    identities: [{ provider: "google" }],
  };
}

function emailUser() {
  return {
    id: USER_ID,
    email: "user@example.com",
    last_sign_in_at: RECENT_SIGN_IN,
    identities: [{ provider: "email" }],
  };
}

afterEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  vi.useRealTimers();
});

describe("deleteAccount server action", () => {
  it("rejects stale sessions before calling deleteAccountForUser", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T12:00:00.000Z"));

    getUser.mockResolvedValue({
      data: {
        user: {
          ...googleUser(),
          last_sign_in_at: "2026-06-15T11:30:00.000Z",
        },
      },
    });

    const { deleteAccount } = await import("@/app/actions/account");
    const result = await deleteAccount("DELETE");
    expect(result?.error).toMatch(/sign out and sign in again/i);
    expect(deleteAccountForUser).not.toHaveBeenCalled();
  });

  it("verifies password for email-only accounts", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T12:00:00.000Z"));

    getUser.mockResolvedValue({ data: { user: emailUser() } });
    signInWithPassword.mockResolvedValue({ error: { message: "bad" } });

    const { deleteAccount } = await import("@/app/actions/account");
    const result = await deleteAccount("DELETE", "wrong");
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "user@example.com",
      password: "wrong",
    });
    expect(result?.error).toMatch(/password does not match/i);
    expect(deleteAccountForUser).not.toHaveBeenCalled();
  });

  it("surfaces deletion failures instead of redirecting", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T12:00:00.000Z"));

    getUser.mockResolvedValue({ data: { user: googleUser() } });
    deleteAccountForUser.mockRejectedValue(
      new (await import("@/lib/account-deletion")).AccountDeletionError(
        "We could not cancel your subscription automatically. Please contact support before deleting your account.",
        false
      )
    );

    const { deleteAccount } = await import("@/app/actions/account");
    const result = await deleteAccount("DELETE");
    expect(result?.error).toMatch(/subscription/i);
    expect(signOut).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("redirects with follow-up params when Apple revocation or sign-out fails", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T12:00:00.000Z"));

    getUser.mockResolvedValue({ data: { user: googleUser() } });
    deleteAccountForUser.mockResolvedValue({
      soleHouseholdsDeleted: [],
      sharedHouseholdsLeft: [],
      stripe: [],
      apple: { action: "failed", error: "http_500" },
    });
    signOut.mockResolvedValue({ error: { message: "network" } });

    const { deleteAccount } = await import("@/app/actions/account");
    await expect(deleteAccount("DELETE")).rejects.toThrow(
      "REDIRECT:/account-deleted?followup=apple&session=uncleared"
    );
  });
});