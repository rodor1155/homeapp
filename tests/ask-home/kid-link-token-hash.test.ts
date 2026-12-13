import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createKidLink, regenerateKidLink } from "@/app/actions/kid-links";
import { DEFAULT_KID_LINK_TTL_DAYS } from "@/lib/kid-view";
import { hashKidToken } from "@/lib/kid-view-hash";

const MIGRATION = readFileSync(
  fileURLToPath(
    new URL(
      "../../supabase/migrations/20261213230000_kid_link_token_hash.sql",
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

describe("migration 20261213230000_kid_link_token_hash", () => {
  it("sorts after kid link hardening", async () => {
    const SELF = "20261213230000_kid_link_token_hash.sql";
    const mustRunAfter = [
      "20261213180000_kid_link_hardening.sql",
      "20261213220000_household_people_adult_write.sql",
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

  it("hashes tokens with built-in sha256 and clears plaintext", () => {
    expect(SQL).toContain(
      "encode(sha256(convert_to(token, 'utf8')), 'hex')"
    );
    expect(SQL).toContain("set token = null");
    expect(SQL).toContain("alter column token_hash set not null");
    expect(SQL).not.toContain("pgcrypto");
    expect(SQL).not.toContain("extensions.digest");
  });

  it("backfills default expires_at and indexes token_hash", () => {
    expect(SQL).toContain(
      "expires_at = pg_catalog.now() + interval '90 days'"
    );
    expect(SQL).toContain("person_kid_links_token_hash_idx");
  });

  it("hardens create_house_request_for_kid_token with token_hash lookup", () => {
    const fn = functionSql("public.create_house_request_for_kid_token");
    expect(fn).toContain("encode(sha256(convert_to(p_token, 'utf8')), 'hex')");
    expect(fn).toContain("l.token_hash = _token_hash");
    expect(fn).toContain("where token_hash = _token_hash");
    expect(SQL).toContain(
      "revoke all on function public.create_house_request_for_kid_token"
    );
    expect(SQL).toContain("to service_role");
    expect(SQL).not.toContain("to authenticated");
  });
});

describe("hashKidToken", () => {
  it("matches Node SHA-256 hex", () => {
    const token = randomBytes(32).toString("base64url");
    const expected = createHash("sha256").update(token, "utf8").digest("hex");
    expect(hashKidToken(token)).toBe(expected);
  });
});

const queryActiveMembership = vi.fn();
const redirect = vi.fn((_url: string) => {
  throw new Error("redirect");
});
const getUser = vi.fn();

type KidLinkRow = Record<string, unknown>;

let kidLinkRows: Map<string, KidLinkRow>;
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

function personKey(personId: string, householdId: string) {
  return `${householdId}:${personId}`;
}

function installKidLinkTableMock() {
  kidLinkRows = new Map();
  fromMock.mockImplementation((table: string) => {
    if (table !== "person_kid_links") {
      throw new Error(`unexpected table ${table}`);
    }
    const filters: Record<string, string> = {};
    const api = {
      select: () => api,
      eq: (col: string, val: string) => {
        filters[col] = val;
        return api;
      },
      maybeSingle: async () => {
        const key = personKey(filters.person_id, filters.household_id);
        const row = kidLinkRows.get(key) ?? null;
        return { data: row, error: null };
      },
      insert: async (row: KidLinkRow) => {
        const key = personKey(
          row.person_id as string,
          row.household_id as string
        );
        kidLinkRows.set(key, { ...row });
        return { error: null };
      },
      update: (row: KidLinkRow) => ({
        eq: (col: string, val: string) => {
          filters[col] = val;
          return {
            eq: (col2: string, val2: string) => {
              filters[col2] = val2;
              return {
                select: () => ({
                  maybeSingle: async () => {
                    const key = personKey(
                      filters.person_id,
                      filters.household_id
                    );
                    const existing = kidLinkRows.get(key);
                    if (!existing) return { data: null, error: null };
                    kidLinkRows.set(key, { ...existing, ...row });
                    return { data: { person_id: filters.person_id }, error: null };
                  },
                }),
                maybeSingle: async () => {
                  const key = personKey(filters.person_id, filters.household_id);
                  const existing = kidLinkRows.get(key);
                  if (!existing) return { data: null, error: null };
                  kidLinkRows.set(key, { ...existing, ...row });
                  return { data: { person_id: filters.person_id }, error: null };
                },
              };
            },
          };
        },
      }),
    };
    return api;
  });
}

describe("createKidLink and regenerateKidLink", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    queryActiveMembership.mockResolvedValue({
      data: { household_id: "h1", role: "owner" },
      error: null,
    });
    installKidLinkTableMock();
  });

  it("stores token_hash (not plaintext) and default 90-day expires_at", async () => {
    const result = await createKidLink("child-1");
    expect(result?.ok).toBe(true);
    expect(result?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const row = kidLinkRows.get(personKey("child-1", "h1"));
    expect(row?.token).toBeNull();
    expect(row?.token_hash).toBe(hashKidToken(result!.token!));
    expect(row?.expires_at).toBeTruthy();
    const expiresMs = new Date(row!.expires_at as string).getTime();
    const minMs = Date.now() + (DEFAULT_KID_LINK_TTL_DAYS - 1) * 86400000;
    const maxMs = Date.now() + (DEFAULT_KID_LINK_TTL_DAYS + 1) * 86400000;
    expect(expiresMs).toBeGreaterThan(minMs);
    expect(expiresMs).toBeLessThan(maxMs);
  });

  it("regenerateKidLink rotates hash and returns plaintext once", async () => {
    await createKidLink("child-1");
    const first = kidLinkRows.get(personKey("child-1", "h1"))!.token_hash;

    const result = await regenerateKidLink("child-1");
    expect(result?.token).toBeTruthy();
    const row = kidLinkRows.get(personKey("child-1", "h1"));
    expect(row?.token).toBeNull();
    expect(row?.token_hash).toBe(hashKidToken(result!.token!));
    expect(row?.token_hash).not.toBe(first);
  });
});

describe("loadKidViewForToken via token_hash", () => {
  afterEach(() => {
    vi.resetModules();
  });

  it("resolves via token_hash, rejects expired, updates last_used_at", async () => {
    const token = "a".repeat(43);
    const tokenHash = hashKidToken(token);
    let lastUsedUpdate: Record<string, unknown> | null = null;

    vi.doMock("@/lib/ask-home", () => ({
      loadKidPersonRequests: async () => ({ items: [], fault: null }),
      loadKidPersonLedgerBalance: async () => null,
    }));

    vi.doMock("@/lib/supabase-admin", () => ({
      createAdminClient: () => ({
        from: (table: string) => {
          const filters: Record<string, string> = {};
          const chain: Record<string, unknown> = {};
          for (const m of ["select", "gte", "lte", "order", "limit"]) {
            chain[m] = () => chain;
          }
          chain.eq = (col: string, val: string) => {
            filters[col] = val;
            return chain;
          };
          chain.update = (row: Record<string, unknown>) => {
            const updateChain: Record<string, unknown> = {};
            updateChain.eq = (_col: string, val: string) => {
              lastUsedUpdate = { ...row, token_hash: val };
              return {
                then: (fn: (r: { error: null }) => unknown) =>
                  Promise.resolve(fn({ error: null })),
              };
            };
            return updateChain;
          };
          chain.maybeSingle = () => {
            if (table === "person_kid_links") {
              if (filters.token_hash === tokenHash) {
                return Promise.resolve({
                  data: {
                    person_id: "p1",
                    household_id: "h1",
                    expires_at: "2099-01-01T00:00:00.000Z",
                  },
                  error: null,
                });
              }
              return Promise.resolve({ data: null, error: null });
            }
            if (table === "household_people") {
              return Promise.resolve({
                data: {
                  id: "p1",
                  name: "Sam",
                  kind: "child",
                  colour: "sky",
                  birthday: null,
                  school_id: null,
                  household_id: "h1",
                  sort_order: 0,
                },
                error: null,
              });
            }
            if (table === "households") {
              return Promise.resolve({ data: { locale: "UK" }, error: null });
            }
            return Promise.resolve({ data: [], error: null });
          };
          return chain;
        },
      }),
    }));

    const { loadKidViewForToken } = await import("@/lib/kid-view-load");
    const payload = await loadKidViewForToken(token);
    expect(payload?.firstName).toBe("Sam");
    expect(lastUsedUpdate).toBeTruthy();
  });

  it("returns null when expires_at is in the past", async () => {
    const token = "b".repeat(43);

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
          chain.update = () => ({
            eq: () => ({
              then: (fn: (r: { error: null }) => unknown) =>
                Promise.resolve(fn({ error: null })),
            }),
          });
          return chain;
        },
      }),
    }));

    const { loadKidViewForToken } = await import("@/lib/kid-view-load");
    expect(await loadKidViewForToken(token)).toBeNull();
  });
});