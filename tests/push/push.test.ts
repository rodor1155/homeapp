import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  apnsReasonIndicatesBadToken,
  apnsReasonIndicatesEnvironmentMismatch,
  buildApnsRequestHeaders,
  DEFAULT_APNS_REQUEST_TIMEOUT_MS,
  type ApnsDeliverFn,
  type ApnsDeliveryInput,
} from "@/lib/push/apns";
import {
  resetApnsJwtCacheForTests,
  setApnsDeliverForTests,
} from "@/lib/push/apns-test-hooks";
import { readApnsCredentials } from "@/lib/push/config";
import { buildAskHomePushPayload } from "@/lib/push/send";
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
      select: (cols?: string, opts?: { count?: string; head?: boolean }) => {
        const filters: Record<string, unknown> = {};
        const builder = {
          eq(col: string, val: unknown) {
            filters[col] = val;
            return builder;
          },
          is(col: string, val: unknown) {
            filters[`${col}__is`] = val;
            return builder;
          },
          maybeSingle: async () => {
            const token = filters.token as string | undefined;
            if (!token) return { data: null, error: null };
            const row = h.devices.get(token);
            if (!row) return { data: null, error: null };
            return {
              data: { user_id: row.user_id, revoked_at: row.revoked_at },
              error: null,
            };
          },
          then(
            onFulfilled: (value: { data?: unknown; count?: number; error: null }) => unknown,
            onRejected?: (reason: unknown) => unknown
          ) {
            try {
              if (opts?.count === "exact" && opts?.head) {
                const userId = filters.user_id as string;
                const count = [...h.devices.values()].filter(
                  (d) => d.user_id === userId && d.revoked_at === null
                ).length;
                return Promise.resolve(onFulfilled({ count, error: null }));
              }

              const userId = filters.user_id as string | undefined;
              const revokedIsNull = filters.revoked_at__is === null;
              const data = [...h.devices.values()]
                .filter((d) => {
                  if (userId && d.user_id !== userId) return false;
                  if (revokedIsNull && d.revoked_at !== null) return false;
                  return true;
                })
                .map(({ id, token, environment }) => ({ id, token, environment }));
              return Promise.resolve(onFulfilled({ data, error: null }));
            } catch (e) {
              return Promise.reject(onRejected?.(e) ?? e);
            }
          },
        };
        return builder;
      },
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
        eq: () => ({
          eq: async () => ({ error: null }),
        }),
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
const SENSITIVE_PLACEHOLDER = "Mia at Willowbrook until 6:30pm";

describe("buildAskHomePushPayload", () => {
  it("uses generic lock-screen copy with no child or location details", () => {
    for (const kind of ["new_request", "decision"] as const) {
      const payload = buildAskHomePushPayload(kind);
      const blob = JSON.stringify(payload);
      expect(blob).not.toMatch(/Mia|Willowbrook|6:30|whereabouts|back by/i);
      expect(payload.title).toBe("Hearth");
      expect(payload.body).toMatch(/request/i);
      expect(payload.body).not.toContain(SENSITIVE_PLACEHOLDER);
    }
    expect(buildAskHomePushPayload("new_request").body).toBe(
      "You have a new request to review."
    );
    expect(buildAskHomePushPayload("decision").body).toBe("A request has been updated.");
  });
});

describe("APNs request headers and errors", () => {
  const baseInput: ApnsDeliveryInput = {
    environment: "sandbox",
    deviceToken: VALID_TOKEN,
    jwt: "jwt-test",
    bundleId: "co.rodor.homeapp",
    payload: { aps: { alert: { title: "Hi", body: "There" } } },
  };

  it("sets apns-priority, apns-expiration (24h default), and optional collapse id", () => {
    const nowSec = 1_700_000_000;
    const defaultHeaders = buildApnsRequestHeaders(baseInput, nowSec);
    expect(defaultHeaders["apns-priority"]).toBe("10");
    expect(defaultHeaders["apns-expiration"]).toBe(String(nowSec + 24 * 60 * 60));
    expect(defaultHeaders["apns-collapse-id"]).toBeUndefined();

    const customHeaders = buildApnsRequestHeaders(
      {
        ...baseInput,
        priority: "5",
        expirationEpochSeconds: nowSec + 120,
        collapseId: "ask-home-household-1",
      },
      nowSec
    );
    expect(customHeaders["apns-priority"]).toBe("5");
    expect(customHeaders["apns-expiration"]).toBe(String(nowSec + 120));
    expect(customHeaders["apns-collapse-id"]).toBe("ask-home-household-1");
  });

  it("uses an 8s default HTTP/2 request timeout constant", () => {
    expect(DEFAULT_APNS_REQUEST_TIMEOUT_MS).toBe(8_000);
  });

  it("treats environment mismatch reasons separately from bad-token revoke", () => {
    expect(
      apnsReasonIndicatesEnvironmentMismatch(400, '{"reason":"DeviceTokenNotForTopic"}')
    ).toBe(true);
    expect(
      apnsReasonIndicatesEnvironmentMismatch(400, '{"reason":"BadEnvironmentKeyInToken"}')
    ).toBe(true);
    expect(apnsReasonIndicatesBadToken(400, '{"reason":"DeviceTokenNotForTopic"}')).toBe(
      false
    );
    expect(apnsReasonIndicatesBadToken(400, '{"reason":"BadEnvironmentKeyInToken"}')).toBe(
      false
    );
    expect(apnsReasonIndicatesBadToken(410, '{"reason":"Unregistered"}')).toBe(true);
    expect(apnsReasonIndicatesBadToken(400, '{"reason":"BadDeviceToken"}')).toBe(true);
  });
});

describe("APNs test hooks and credentials", () => {
  const envSnapshot = { ...process.env };

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env = { ...envSnapshot };
    setApnsDeliverForTests(null);
    resetApnsJwtCacheForTests();
  });

  it("refuses deliver override outside NODE_ENV=test", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => setApnsDeliverForTests(async () => ({ status: 200, body: "" }))).toThrow(
      /NODE_ENV=test/
    );
  });

  it("refuses JWT cache reset outside NODE_ENV=test", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => resetApnsJwtCacheForTests()).toThrow(/NODE_ENV=test/);
  });

  it("readApnsCredentials returns null when APNS_BUNDLE_ID is missing", () => {
    vi.stubEnv("NODE_ENV", "test");
    process.env.APNS_KEY_ID = "KEY";
    process.env.APNS_TEAM_ID = "TEAM";
    process.env.APNS_PRIVATE_KEY = "-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----";
    delete process.env.APNS_BUNDLE_ID;

    expect(readApnsCredentials()).toBeNull();
  });

  it("readApnsCredentials includes bundle id when all vars are set", () => {
    vi.stubEnv("NODE_ENV", "test");
    process.env.APNS_KEY_ID = "KEY";
    process.env.APNS_TEAM_ID = "TEAM";
    process.env.APNS_PRIVATE_KEY = "key";
    process.env.APNS_BUNDLE_ID = "co.rodor.homeapp";

    expect(readApnsCredentials()).toEqual({
      keyId: "KEY",
      teamId: "TEAM",
      privateKey: "key",
      bundleId: "co.rodor.homeapp",
    });
  });
});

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
    const hooks = await import("@/lib/push/apns-test-hooks");
    hooks.setApnsDeliverForTests(async () => ({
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

  it("does not revoke on APNs environment mismatch responses", async () => {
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
                environment: "production",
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
    const hooks = await import("@/lib/push/apns-test-hooks");
    hooks.setApnsDeliverForTests(async () => ({
      status: 400,
      body: '{"reason":"DeviceTokenNotForTopic"}',
    }));
    vi.spyOn(apns, "getApnsJwt").mockReturnValue("jwt");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { sendPushToUser } = await import("@/lib/push/send");
    const result = await sendPushToUser("user-1", { title: "Hi", body: "There" });

    expect(result.sent).toBe(0);
    expect(revoked).toBe(false);
    expect(warnSpy).toHaveBeenCalledWith(
      "[push] APNs environment mismatch for device",
      "dev-1",
      "production"
    );
    warnSpy.mockRestore();
  });

  it("passes collapse id and expiration to APNs delivery", async () => {
    process.env.PUSH_ENABLED = "1";
    process.env.APNS_KEY_ID = "KEY";
    process.env.APNS_TEAM_ID = "TEAM";
    process.env.APNS_BUNDLE_ID = "co.rodor.homeapp";
    process.env.APNS_PRIVATE_KEY = "any";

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
    }));

    vi.resetModules();
    const apns = await import("@/lib/push/apns");
    const hooks = await import("@/lib/push/apns-test-hooks");
    const deliver = vi.fn(async () => ({ status: 200, body: "" })) as ApnsDeliverFn;
    hooks.setApnsDeliverForTests(deliver);
    vi.spyOn(apns, "getApnsJwt").mockReturnValue("jwt");
    const { sendPushToUser } = await import("@/lib/push/send");
    await sendPushToUser(
      "user-1",
      buildAskHomePushPayload("new_request"),
      {
        collapseId: "ask-home-1",
        expirationEpochSeconds: 1_800_000_000,
        priority: "5",
      }
    );

    expect(deliver).toHaveBeenCalledWith(
      expect.objectContaining({
        collapseId: "ask-home-1",
        expirationEpochSeconds: 1_800_000_000,
        priority: "5",
      })
    );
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

describe("registerPushDevice", () => {
  const OTHER_TOKEN = "b".repeat(64);

  beforeEach(() => {
    h.devices.clear();
    h.upsertCalls = 0;
    h.adminFrom.mockImplementation(() => h.makeAdminTable());
    h.membership.value = { household_id: "household-9" };
  });

  it("rejects cross-user hijack of an active token with 409", async () => {
    h.devices.set(VALID_TOKEN, {
      id: "dev-other",
      token: VALID_TOKEN,
      environment: "production",
      user_id: "user-victim",
      revoked_at: null,
    });

    const { registerPushDevice } = await import("@/lib/push/register");
    const supabase = { from: h.userFrom } as never;
    const result = await registerPushDevice(supabase, "user-attacker", {
      token: VALID_TOKEN,
      environment: "sandbox",
    });

    expect(result).toEqual({
      ok: false,
      error: "This device token is already registered to another account.",
      status: 409,
    });
    expect(h.upsertCalls).toBe(0);
    expect(h.devices.get(VALID_TOKEN)?.user_id).toBe("user-victim");
  });

  it("allows same-user re-registration and updates the row", async () => {
    h.devices.set(VALID_TOKEN, {
      id: "dev-1",
      token: VALID_TOKEN,
      environment: "production",
      user_id: "user-42",
      revoked_at: null,
    });

    const { registerPushDevice } = await import("@/lib/push/register");
    const supabase = { from: h.userFrom } as never;
    const result = await registerPushDevice(supabase, "user-42", {
      token: VALID_TOKEN,
      environment: "sandbox",
      appVersion: "2.0.0",
    });

    expect(result).toEqual({ ok: true });
    expect(h.upsertCalls).toBe(1);
    const stored = h.devices.get(VALID_TOKEN);
    expect(stored?.user_id).toBe("user-42");
    expect(stored?.environment).toBe("sandbox");
  });

  it("enforces the per-user active device cap for new tokens", async () => {
    const { MAX_ACTIVE_PUSH_DEVICES_PER_USER, registerPushDevice } =
      await import("@/lib/push/register");

    for (let i = 0; i < MAX_ACTIVE_PUSH_DEVICES_PER_USER; i++) {
      const token = String(i).padStart(64, "c");
      h.devices.set(token, {
        id: `dev-${i}`,
        token,
        environment: "sandbox",
        user_id: "user-42",
        revoked_at: null,
      });
    }

    const supabase = { from: h.userFrom } as never;
    const result = await registerPushDevice(supabase, "user-42", {
      token: OTHER_TOKEN,
      environment: "sandbox",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(429);
      expect(result.error).toContain(String(MAX_ACTIVE_PUSH_DEVICES_PER_USER));
    }
    expect(h.upsertCalls).toBe(0);
  });
});

describe("DELETE /api/push/register", () => {
  beforeEach(() => {
    h.devices.clear();
    h.upsertCalls = 0;
    h.adminFrom.mockImplementation(() => h.makeAdminTable());
    h.getUser.mockResolvedValue({ data: { user: { id: "user-42" } } });
  });

  it("rejects tokens passed in the query string", async () => {
    const { DELETE } = await import("@/app/api/push/register/route");
    const response = await DELETE(
      new Request(
        `https://homeapp.test/api/push/register?token=${VALID_TOKEN}`,
        { method: "DELETE" }
      )
    );
    expect(response.status).toBe(400);
    const json = (await response.json()) as { error: string };
    expect(json.error).toMatch(/body/i);
  });

  it("accepts tokens in the JSON body", async () => {
    const { DELETE } = await import("@/app/api/push/register/route");
    const response = await DELETE(
      new Request("https://homeapp.test/api/push/register", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: VALID_TOKEN }),
      })
    );
    expect(response.status).toBe(200);
  });
});

describe("POST /api/push/register rate limit", () => {
  beforeEach(() => {
    h.devices.clear();
    h.upsertCalls = 0;
    h.adminFrom.mockImplementation(() => h.makeAdminTable());
    h.getUser.mockResolvedValue({ data: { user: { id: "user-rate" } } });
    h.membership.value = { household_id: "household-9" };
  });

  it("returns 429 after excessive registrations in the same window", async () => {
    vi.resetModules();
    const { takeToken } = await import("@/lib/rate-limit");
    const userId = "user-rate";
    for (let i = 0; i < 20; i++) {
      expect(
        takeToken(`push-register:user:${userId}`, {
          limit: 20,
          windowMs: 60 * 60 * 1000,
        })
      ).toBe(true);
    }
    expect(
      takeToken(`push-register:user:${userId}`, {
        limit: 20,
        windowMs: 60 * 60 * 1000,
      })
    ).toBe(false);

    const { POST } = await import("@/app/api/push/register/route");
    const response = await POST(
      new Request("https://homeapp.test/api/push/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: VALID_TOKEN, environment: "sandbox" }),
      })
    );
    expect(response.status).toBe(429);
  });
});