import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  apnsReasonIndicatesBadToken,
  resetApnsJwtCacheForTests,
  setApnsDeliverForTests,
  type ApnsDeliverFn,
} from "@/lib/push/apns";
import { isValidPushToken, normalisePushToken } from "@/lib/push/token";

const h = vi.hoisted(() => {
  const devices = new Map<
    string,
    { id: string; token: string; environment: string; user_id: string; revoked_at: string | null }
  >();
  return {
    devices,
    upsertCalls: 0,
    getUser: vi.fn(),
    membership: { value: { household_id: "household-1" } as unknown },
    makeAdminTable: () => ({
      select: () => ({
        eq: () => ({
          is: async () => ({
            data: [...h.devices.values()]
              .filter((d) => !d.revoked_at)
              .map(({ id, token, environment }) => ({ id, token, environment })),
            error: null,
          }),
        }),
      }),
      upsert: async (row: Record<string, unknown>) => {
        h.upsertCalls += 1;
        const token = String(row.token);
        const id = h.devices.get(token)?.id ?? `dev-${token.slice(0, 8)}`;
        h.devices.set(token, {
          id,
          token,
          environment: String(row.environment),
          user_id: String(row.user_id),
          revoked_at: (row.revoked_at as string | null) ?? null,
        });
        return { error: null };
      },
      update: () => ({
        eq: async () => ({ error: null }),
      }),
    }),
    adminFrom: vi.fn(),
    userFrom: vi.fn(() => ({
      delete: () => ({
        eq: function chain() { return this; },
        async then() {
          return { error: null };
        },
      }),
    })),
  };
});

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({ from: (table: string) => h.adminFrom(table) }),
}));

vi.mock("@/lib/supabase-server", () => ({
  createClient: async () => ({
    auth: { getUser: h.getUser },
    from: h.userFrom,
  }),
}));

vi.mock("@/lib/household", () => ({
  queryActiveMembership: async () => ({ data: h.membership.value, error: null }),
}));

const VALID_TOKEN = "a".repeat(64);

describe("push token validation", () => {
  it("accepts hex tokens between 32 and 200 characters", () => {
    expect(isValidPushToken(VALID_TOKEN)).toBe(true);
    expect(isValidPushToken("g".repeat(64))).toBe(false);
    expect(isValidPushToken("ab")).toBe(false);
  });

  it("normalises to lowercase", () => {
    expect(normalisePushToken("Ab".repeat(32))).toBe("ab".repeat(32));
  });
});

describe("sendPushToUser", () => {
  const envSnapshot = { ...process.env };

  beforeEach(() => {
    process.env = { ...envSnapshot };
    h.devices.clear();
    h.upsertCalls = 0;
    h.adminFrom.mockImplementation(() => h.makeAdminTable());
    resetApnsJwtCacheForTests();
    setApnsDeliverForTests(null);
    h.getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    h.devices.set(VALID_TOKEN, {
      id: "dev-1",
      token: VALID_TOKEN,
      environment: "sandbox",
      user_id: "user-1",
      revoked_at: null,
    });
  });

  afterEach(() => {
    process.env = envSnapshot;
    setApnsDeliverForTests(null);
    resetApnsJwtCacheForTests();
  });

  it("does not call APNs when PUSH_ENABLED is off", async () => {
    delete process.env.PUSH_ENABLED;
    const deliver = vi.fn() as ApnsDeliverFn;
    setApnsDeliverForTests(deliver);

    vi.resetModules();
    const { sendPushToUser } = await import("@/lib/push/send");
    const result = await sendPushToUser("user-1", {
      title: "Hi",
      body: "There",
    });

    expect(result).toEqual({ sent: 0, skipped: "push_disabled" });
    expect(deliver).not.toHaveBeenCalled();
  });

  it("skips when credentials are missing", async () => {
    process.env.PUSH_ENABLED = "1";
    delete process.env.APNS_KEY_ID;
    const deliver = vi.fn() as ApnsDeliverFn;
    setApnsDeliverForTests(deliver);

    vi.resetModules();
    const { sendPushToUser } = await import("@/lib/push/send");
    const result = await sendPushToUser("user-1", { title: "Hi", body: "There" });

    expect(result).toEqual({ sent: 0, skipped: "missing_credentials" });
    expect(deliver).not.toHaveBeenCalled();
  });

  it("revokes devices on HTTP 410", async () => {
    process.env.PUSH_ENABLED = "1";
    process.env.APNS_KEY_ID = "KEY";
    process.env.APNS_TEAM_ID = "TEAM";
    process.env.APNS_BUNDLE_ID = "co.rodor.homeapp";
    process.env.APNS_PRIVATE_KEY = "any";

    let revoked = false;
    h.adminFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          is: async () => ({
            data: [
              {
                id: "dev-1",
                token: VALID_TOKEN,
                environment: "sandbox",
              },
            ],
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: async () => {
          revoked = true;
          return { error: null };
        },
      }),
    }));

    vi.resetModules();
    const apns = await import("@/lib/push/apns");
    apns.setApnsDeliverForTests(async () => ({
      status: 410,
      body: '{"reason":"Unregistered"}',
    }));
    vi.spyOn(apns, "getApnsJwt").mockReturnValue("jwt");
    const { sendPushToUser } = await import("@/lib/push/send");
    const result = await sendPushToUser("user-1", { title: "Hi", body: "There" });

    expect(result.sent).toBe(0);
    expect(revoked).toBe(true);
  });

  it("detects BadDeviceToken bodies", () => {
    expect(apnsReasonIndicatesBadToken(400, '{"reason":"BadDeviceToken"}')).toBe(true);
    expect(apnsReasonIndicatesBadToken(400, '{"reason":"PayloadTooLarge"}')).toBe(false);
  });
});

describe("POST /api/push/register", () => {
  beforeEach(() => {
    h.devices.clear();
    h.upsertCalls = 0;
    h.adminFrom.mockImplementation(() => h.makeAdminTable());
    h.getUser.mockResolvedValue({ data: { user: { id: "user-42" } } });
    h.membership.value = { household_id: "household-9" };
  });

  it("is idempotent for the same token", async () => {
    const { POST } = await import("@/app/api/push/register/route");

    const body = JSON.stringify({
      token: VALID_TOKEN,
      environment: "sandbox",
      appVersion: "1.0.0",
    });
    const req = () =>
      POST(
        new Request("https://homeapp.test/api/push/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        })
      );

    const first = await req();
    const second = await req();
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(h.upsertCalls).toBe(2);
    const stored = h.devices.get(VALID_TOKEN);
    expect(stored?.user_id).toBe("user-42");
    expect(stored?.environment).toBe("sandbox");
  });

  it("rejects unauthenticated callers", async () => {
    h.getUser.mockResolvedValueOnce({ data: { user: null } });
    const { POST } = await import("@/app/api/push/register/route");
    const response = await POST(
      new Request("https://homeapp.test/api/push/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: VALID_TOKEN, environment: "sandbox" }),
      })
    );
    expect(response.status).toBe(401);
  });
});