import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({ rpc: h.rpc }),
}));

let quota: typeof import("@/lib/home-map-quota");

async function loadQuota() {
  vi.resetModules();
  return import("@/lib/home-map-quota");
}

beforeEach(async () => {
  h.rpc.mockReset();
  quota = await loadQuota();
  quota.clearHomeMapStitchLocalQuotaForTests();
});

afterEach(() => {
  quota.clearHomeMapStitchLocalQuotaForTests();
});

describe("consumeLocalHomeMapStitch", () => {
  const limits = { user: 2, global: 100 };
  const now = Date.UTC(2026, 5, 10, 12, 0, 0);

  it("allows stitches until the per-user daily cap", () => {
    expect(quota.consumeLocalHomeMapStitch("u1", limits, now)).toBe("ok");
    expect(quota.consumeLocalHomeMapStitch("u1", limits, now)).toBe("ok");
    expect(quota.consumeLocalHomeMapStitch("u1", limits, now)).toBe("user_limit");
    expect(quota.consumeLocalHomeMapStitch("u2", limits, now)).toBe("ok");
  });

  it("enforces the global cap for token-auth stitches (no user id)", () => {
    const tight = { user: 80, global: 2 };
    expect(quota.consumeLocalHomeMapStitch(null, tight, now)).toBe("ok");
    expect(quota.consumeLocalHomeMapStitch(null, tight, now)).toBe("ok");
    expect(quota.consumeLocalHomeMapStitch(null, tight, now)).toBe("global_limit");
  });
});

describe("consumeHomeMapStitch", () => {
  it("uses durable Postgres counters when the RPC succeeds", async () => {
    h.rpc.mockResolvedValue({ data: "ok", error: null });
    await expect(quota.consumeHomeMapStitch("user-a")).resolves.toBe("ok");
    expect(h.rpc).toHaveBeenCalledWith("consume_home_map_stitch", expect.any(Object));
  });

  it("falls back to local isolate limits when the RPC errors", async () => {
    process.env.HOME_MAP_STITCH_USER_DAILY_LIMIT = "1";
    quota = await loadQuota();
    quota.clearHomeMapStitchLocalQuotaForTests();

    h.rpc.mockResolvedValue({ data: null, error: { message: "function does not exist" } });

    expect(await quota.consumeHomeMapStitch("user-b")).toBe("ok");
    expect(await quota.consumeHomeMapStitch("user-b")).toBe("user_limit");
    expect(h.rpc).toHaveBeenCalled();

    delete process.env.HOME_MAP_STITCH_USER_DAILY_LIMIT;
  });
});