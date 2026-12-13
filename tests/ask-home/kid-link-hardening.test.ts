import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MIGRATION = readFileSync(
  fileURLToPath(
    new URL(
      "../../supabase/migrations/20261213180000_kid_link_hardening.sql",
      import.meta.url
    )
  ),
  "utf8"
);

const SQL = MIGRATION.replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase();

function functionSql(name: string): string {
  const start = SQL.indexOf(`create or replace function ${name}(`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  const open = SQL.indexOf("$$", start);
  const close = SQL.indexOf("$$", open + 2);
  return SQL.slice(start, close + 2);
}

import { submitKidHouseRequest } from "@/app/actions/kid-ask-home";
import {
  clientIpFromHeaders,
  friendlyKidRpcError,
} from "@/lib/kid-ask-home-helpers";
import { createKidLink } from "@/app/actions/kid-links";
import { takeToken } from "@/lib/rate-limit";

describe("migration 20261213180000_kid_link_hardening", () => {
  it("sorts after kid request and teen restriction migrations", async () => {
    const SELF = "20261213180000_kid_link_hardening.sql";
    const mustRunAfter = [
      "20260926160000_person_kid_links.sql",
      "20261212020000_ask_home_kid_request.sql",
      "20261213160000_teen_role_restrictions.sql",
    ];
    const { readdirSync } = await import("node:fs");
    const files = readdirSync(
      fileURLToPath(new URL("../../supabase/migrations/", import.meta.url))
    ).sort();
    expect(files).toContain(SELF);
    for (const earlier of mustRunAfter) {
      expect(files).toContain(earlier);
      expect(SELF.localeCompare(earlier)).toBeGreaterThan(0);
    }
  });

  it("adds person_kid_links lifecycle columns", () => {
    expect(SQL).toContain("add column if not exists last_used_at timestamptz");
    expect(SQL).toContain("add column if not exists expires_at timestamptz");
    expect(SQL).toContain(
      "add column if not exists asks_enabled boolean not null default true"
    );
  });

  it("adds created_via_kid_link_person_id on house_requests", () => {
    expect(SQL).toContain("created_via_kid_link_person_id uuid");
  });

  it("hardens create_house_request_for_kid_token", () => {
    const fn = functionSql("public.create_house_request_for_kid_token");
    expect(fn).toContain("_expires_at <= pg_catalog.now()");
    expect(fn).toContain("asks are paused for this link");
    expect(fn).toContain("rate limit reached");
    expect(fn).toContain("r.created_by is null");
    expect(fn).toContain("interval '1 hour'");
    expect(fn).toContain("set last_used_at = pg_catalog.now()");
    expect(fn).toContain("created_via_kid_link_person_id");
    expect(SQL).toContain(
      "revoke all on function public.create_house_request_for_kid_token"
    );
    expect(SQL).toContain(
      "grant execute on function public.create_house_request_for_kid_token"
    );
    expect(SQL).toContain("to service_role");
  });
});

describe("friendlyKidRpcError", () => {
  it("maps rate limit and paused asks", () => {
    expect(friendlyKidRpcError("Rate limit reached.")).toMatch(/hour/i);
    expect(friendlyKidRpcError("Asks are paused for this link.")).toMatch(
      /paused/i
    );
  });
});

describe("clientIpFromHeaders", () => {
  it("prefers the first x-forwarded-for hop", () => {
    const headers = new Headers({
      "x-forwarded-for": "203.0.113.1, 10.0.0.1",
    });
    expect(clientIpFromHeaders(headers)).toBe("203.0.113.1");
  });

  it("falls back to x-real-ip then unknown", () => {
    expect(
      clientIpFromHeaders(new Headers({ "x-real-ip": "198.51.100.2" }))
    ).toBe("198.51.100.2");
    expect(clientIpFromHeaders(new Headers())).toBe("unknown");
  });
});

const queryActiveMembership = vi.fn();
const redirect = vi.fn((_url: string) => {
  throw new Error("redirect");
});
const getUser = vi.fn();
const fromMock = vi.fn();

vi.mock("@/lib/household", () => ({
  queryActiveMembership: (...args: unknown[]) => queryActiveMembership(...args),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => redirect(url),
}));

vi.mock("@/lib/supabase-server", () => ({
  createClient: async () => ({
    auth: { getUser },
    from: fromMock,
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const headersMock = vi.fn();
vi.mock("next/headers", () => ({
  headers: () => headersMock(),
}));

describe("kid-links adult-only guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    queryActiveMembership.mockResolvedValue({
      data: { household_id: "h1", role: "teen" },
      error: null,
    });
    fromMock.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    });
  });

  it("rejects teens before touching person_kid_links", async () => {
    const result = await createKidLink("child-1");
    expect(result).toEqual({
      error: "Only adults can manage kid view links for this household.",
    });
    expect(fromMock).not.toHaveBeenCalled();
  });
});

describe("submitKidHouseRequest IP rate limit", () => {
  const validToken = "a".repeat(43);

  beforeEach(() => {
    vi.clearAllMocks();
    headersMock.mockResolvedValue(
      new Headers({ "x-forwarded-for": "198.51.100.9" })
    );
  });

  afterEach(() => {
    vi.resetModules();
  });

  it("returns the friendly rate-limit message when the IP bucket is full", async () => {
    const ip = "198.51.100.9";
    for (let i = 0; i < 5; i++) {
      expect(
        takeToken(`kid-ask:ip:${ip}`, {
          limit: 5,
          windowMs: 60 * 60 * 1000,
        })
      ).toBe(true);
    }
    expect(
      takeToken(`kid-ask:ip:${ip}`, {
        limit: 5,
        windowMs: 60 * 60 * 1000,
      })
    ).toBe(false);

    const form = new FormData();
    form.set("token", validToken);
    form.set("kind", "lift");
    form.set("summary", "Football");
    form.set("starts_at_local", "2026-12-12T18:00");

    const result = await submitKidHouseRequest(undefined, form);
    expect(result?.error).toMatch(/hour/i);
  });
});

describe("loadKidViewForToken expired link", () => {
  afterEach(() => {
    vi.resetModules();
  });

  it("returns null when expires_at is in the past", async () => {
    vi.doMock("@/lib/supabase-admin", () => ({
      createAdminClient: () => ({
        from: (table: string) => {
          const chain: Record<string, unknown> = {};
          for (const m of ["select", "eq", "gte", "lte", "order", "limit"]) {
            chain[m] = () => chain;
          }
          chain.maybeSingle = () =>
            Promise.resolve({
              data:
                table === "person_kid_links"
                  ? {
                      person_id: "p1",
                      household_id: "h1",
                      expires_at: "2020-01-01T00:00:00.000Z",
                    }
                  : null,
              error: null,
            });
          return chain;
        },
      }),
    }));

    const { loadKidViewForToken } = await import("@/lib/kid-view-load");
    const payload = await loadKidViewForToken("t".repeat(43));
    expect(payload).toBeNull();
  });
});