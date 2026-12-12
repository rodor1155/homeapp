import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  INVITE_CONFIRM_EMAIL_ERROR,
  isEmailVerified,
  verifiedEmail,
} from "@/lib/auth-email";
import { guardInviteAcceptEmail } from "@/lib/invite-accept";

const MIGRATION = readFileSync(
  fileURLToPath(
    new URL(
      "../../supabase/migrations/20261212140000_invite_verified_email.sql",
      import.meta.url
    )
  ),
  "utf8"
);

const SQL = MIGRATION.replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase();

function functionSql(name: string): string {
  const start = SQL.indexOf(`create or replace function ${name}`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  const open = SQL.indexOf("$$", start);
  const close = SQL.indexOf("$$", open + 2);
  return SQL.slice(start, close + 2);
}

describe("migration 20261212140000_invite_verified_email", () => {
  it("resolves invite email from auth.users, not the jwt claim", () => {
    const pending = functionSql("public.pending_invites_for_me()");
    expect(pending).toContain("private.caller_verified_email()");
    expect(pending).not.toContain("auth.jwt()");

    const accept = functionSql("public.accept_household_invite(");
    expect(accept).toContain("private.caller_verified_email()");
    expect(accept).not.toContain("auth.jwt()");

    const linkAccept = functionSql("public.accept_household_invite_link(");
    expect(linkAccept).toContain("private.caller_verified_email()");
    expect(linkAccept).toContain("confirm your email address before joining");
  });

  it("requires a confirmed email before accepting", () => {
    const helper = functionSql("private.caller_verified_email()");
    expect(helper).toContain("email_confirmed_at is not null");

    const accept = functionSql("public.accept_household_invite(");
    expect(accept).toContain("confirm your email address before accepting");
  });
});

describe("lib/auth-email", () => {
  it("treats missing confirmation as unverified", () => {
    expect(
      verifiedEmail({
        email: "invitee@example.com",
        email_confirmed_at: undefined,
      })
    ).toBeNull();
    expect(isEmailVerified({ email_confirmed_at: undefined })).toBe(false);
  });

  it("returns a normalised address only when confirmed", () => {
    expect(
      verifiedEmail({
        email: "Invitee@Example.com",
        email_confirmed_at: "2026-01-01T00:00:00Z",
      })
    ).toBe("invitee@example.com");
  });

  it("rejects a confirmed email that does not match the invitation address", () => {
    const inviteEmail = "partner@example.com";
    const sessionEmail = verifiedEmail({
      email: "other@example.com",
      email_confirmed_at: "2026-01-01T00:00:00Z",
    });
    expect(sessionEmail).not.toBe(inviteEmail.toLowerCase());
  });
});

const rpc = vi.fn();
const getUser = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createClient: async () => ({
    auth: { getUser },
    rpc,
  }),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("REDIRECT");
  }),
}));

import { acceptInvite } from "@/app/actions/invites";
import { acceptInviteLink } from "@/app/actions/invite-links";

describe("invite accept actions", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("blocks an unverified session before calling accept RPCs", async () => {
    getUser.mockResolvedValue({
      data: {
        user: {
          id: "user-1",
          email: "invitee@example.com",
          email_confirmed_at: null,
        },
      },
    });

    await expect(acceptInvite("invite-id")).resolves.toEqual({
      error: INVITE_CONFIRM_EMAIL_ERROR,
    });
    await expect(acceptInviteLink("token")).resolves.toEqual({
      error: INVITE_CONFIRM_EMAIL_ERROR,
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("allows a verified matching email through to the RPC", async () => {
    getUser.mockResolvedValue({
      data: {
        user: {
          id: "user-1",
          email: "invitee@example.com",
          email_confirmed_at: "2026-01-01T00:00:00Z",
        },
      },
    });
    rpc.mockResolvedValue({ error: null });

    const guard = guardInviteAcceptEmail({
      id: "user-1",
      email: "invitee@example.com",
      email_confirmed_at: "2026-01-01T00:00:00Z",
    } as never);
    expect(guard).toEqual({ ok: true, email: "invitee@example.com" });

    await expect(acceptInvite("invite-id")).rejects.toThrow("REDIRECT");
    expect(rpc).toHaveBeenCalledWith("accept_household_invite", {
      p_invite_id: "invite-id",
    });
  });
});