import { afterEach, describe, expect, it, vi } from "vitest";

type EqFilter = { column: string; value: string };

const requestsData = [
  {
    id: "mine-1",
    household_id: "h1",
    person_id: "p1",
    kind: "go_out",
    summary: "Mine",
    where_to: null,
    starts_at: "2026-12-12T18:00:00.000Z",
    back_by: "2026-12-12T21:00:00.000Z",
    amount_pence: null,
    note: null,
    status: "pending",
    decided_at: null,
    decision_note: null,
    approved_back_by: null,
    created_at: "2026-12-12T12:00:00.000Z",
  },
  {
    id: "other-1",
    household_id: "h1",
    person_id: "p-other",
    kind: "money",
    summary: "Theirs",
    where_to: null,
    starts_at: "2026-12-12T18:00:00.000Z",
    back_by: null,
    amount_pence: 500,
    note: null,
    status: "pending",
    decided_at: null,
    decision_note: null,
    approved_back_by: null,
    created_at: "2026-12-12T11:00:00.000Z",
  },
];

function makeClient() {
  let lastRequestFilters: EqFilter[] = [];
  let lastLedgerRpc:
    | { name: string; args: Record<string, unknown> }
    | null = null;

  const from = (table: string) => {
    const filters: EqFilter[] = [];
    if (table === "house_requests") lastRequestFilters = filters;

    const resultForTable = () =>
      table === "house_requests"
        ? {
            data: requestsData.filter((row) =>
              filters.every(
                (f) =>
                  String((row as Record<string, unknown>)[f.column]) === f.value
              )
            ),
            error: null,
          }
        : { data: [] as unknown[], error: null };

    const row =
      table === "person_kid_links"
        ? {
            person_id: "p1",
            household_id: "h1",
            expires_at: "2099-01-01T00:00:00.000Z",
          }
        : table === "household_people"
          ? {
              id: "p1",
              name: "Alex Test",
              kind: "child",
              school_id: null,
              birthday: null,
              colour: null,
              sort_order: 0,
            }
          : table === "households"
            ? { locale: "UK" }
            : null;

    const chain: Record<string, unknown> = {};
    for (const m of [
      "select",
      "gte",
      "lte",
      "lt",
      "gt",
      "in",
      "order",
      "limit",
    ]) {
      chain[m] = () => chain;
    }
    chain.eq = (column: string, value: string) => {
      filters.push({ column, value });
      return chain;
    };
    chain.update = () => ({
      eq: () => ({
        then: (fn: (r: { error: null }) => unknown) =>
          Promise.resolve(fn({ error: null })),
      }),
    });
    chain.maybeSingle = () => Promise.resolve({ data: row, error: null });
    chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve(resultForTable()).then(res, rej);
    return chain;
  };

  return {
    from,
    rpc: (name: string, args: Record<string, unknown>) => {
      lastLedgerRpc = { name, args };
      if (name === "person_ledger_balance") {
        return Promise.resolve({ data: 150, error: null });
      }
      return Promise.resolve({ data: null, error: { message: "unknown" } });
    },
    get requestFilters() {
      return lastRequestFilters;
    },
    get ledgerRpc() {
      return lastLedgerRpc;
    },
  };
}

let client = makeClient();

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => client,
}));

afterEach(() => {
  client = makeClient();
  vi.resetModules();
});

describe("loadKidViewForToken ask-home scope", () => {
  it("returns only this person's requests and ledger sum", async () => {
    const { loadKidViewForToken } = await import("@/lib/kid-view-load");
    const token = "t".repeat(43);
    const payload = await loadKidViewForToken(token);

    expect(payload).not.toBeNull();
    expect(payload!.askHome.requests).toHaveLength(1);
    expect(payload!.askHome.requests[0]?.id).toBe("mine-1");
    expect(payload!.askHome.balancePence).toBe(150);

    expect(client.requestFilters).toEqual(
      expect.arrayContaining([
        { column: "person_id", value: "p1" },
        { column: "household_id", value: "h1" },
      ])
    );
    expect(client.ledgerRpc).toEqual({
      name: "person_ledger_balance",
      args: { p_household_id: "h1", p_person_id: "p1" },
    });
  });
});