import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LEDGER_RECENT_ENTRIES_LIMIT,
  loadKidPersonLedgerBalance,
  loadLedger,
} from "@/lib/ask-home";

const MIGRATION = readFileSync(
  fileURLToPath(
    new URL(
      "../../supabase/migrations/20261213200000_ledger_balance_sql_aggregate.sql",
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

describe("migration 20261213200000_ledger_balance_sql_aggregate", () => {
  it("sorts after teen Ask Home person-scope migration", async () => {
    const SELF = "20261213200000_ledger_balance_sql_aggregate.sql";
    const mustRunAfter = [
      "20261213150000_teen_ask_home_person_scope.sql",
      "20261213190000_ask_home_invariants.sql",
    ];
    const { readdirSync } = await import("node:fs");
    const files = readdirSync(
      fileURLToPath(new URL("../../supabase/migrations/", import.meta.url))
    ).sort();
    expect(files).toContain(SELF);
    for (const earlier of mustRunAfter) {
      expect(files.indexOf(SELF)).toBeGreaterThan(files.indexOf(earlier));
    }
  });

  it("aggregates with coalesce(sum(amount_pence), 0) and empty search_path", () => {
    for (const fn of ["public.person_ledger_balance", "public.household_ledger_balances"]) {
      const body = functionSql(fn);
      expect(body).toContain("set search_path = ''");
      expect(body).toContain("coalesce(sum(l.amount_pence), 0)");
    }
  });

  it("scopes person_ledger_balance like ledger RLS (adult, own teen, service_role)", () => {
    const body = functionSql("public.person_ledger_balance");
    expect(body).toContain("private.is_household_adult");
    expect(body).toContain("p.user_id = (select auth.uid())");
    expect(body).toContain("service_role");
    expect(MIGRATION).toMatch(
      /grant execute on function public\.person_ledger_balance\(uuid, uuid\) to authenticated, service_role;/
    );
  });

  it("restricts household_ledger_balances to signed-in household members", () => {
    const body = functionSql("public.household_ledger_balances");
    expect(body).toContain("private.is_household_member");
    expect(body).toContain("private.is_household_adult");
    expect(body).not.toContain("service_role");
  });
});

type EqFilter = { column: string; value: string };

function makeLedgerClient(options: {
  balanceRows: { person_id: string; balance_pence: number }[];
  entries: {
    id: string;
    household_id: string;
    person_id: string;
    amount_pence: number;
    note: string | null;
    created_at: string;
  }[];
}) {
  let lastEntriesLimit: number | null = null;
  let lastRpc:
    | { name: string; args: Record<string, unknown> }
    | null = null;
  let ledgerSelectWide = false;

  const people = [
    { id: "p-adult", name: "Parent" },
    { id: "p-child", name: "Child" },
  ];

  const from = (table: string) => {
    const filters: EqFilter[] = [];
    let selectArg = "";
    const chain: Record<string, unknown> = {};
    for (const m of ["gte", "lte", "order"]) {
      chain[m] = () => chain;
    }
    chain.select = (cols: string) => {
      selectArg = cols;
      if (table === "house_ledger_entries" && !cols.includes("id,")) {
        ledgerSelectWide = true;
      }
      return chain;
    };
    chain.eq = (column: string, value: string) => {
      filters.push({ column, value });
      return chain;
    };
    chain.limit = (n: number) => {
      lastEntriesLimit = n;
      return chain;
    };
    chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
      if (table === "household_people") {
        return Promise.resolve({ data: people, error: null }).then(res, rej);
      }
      if (table === "house_ledger_entries") {
        const rows = options.entries.filter((row) =>
          filters.every(
            (f) =>
              String((row as Record<string, unknown>)[f.column]) === f.value
          )
        );
        return Promise.resolve({ data: rows, error: null }).then(res, rej);
      }
      return Promise.resolve({ data: [], error: null }).then(res, rej);
    };
    return chain;
  };

  return {
    from,
    rpc: (name: string, args: Record<string, unknown>) => {
      lastRpc = { name, args };
      if (name === "household_ledger_balances") {
        return Promise.resolve({ data: options.balanceRows, error: null });
      }
      if (name === "person_ledger_balance") {
        const pid = args.p_person_id as string;
        const row = options.balanceRows.find((r) => r.person_id === pid);
        return Promise.resolve({
          data: row?.balance_pence ?? 0,
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: { message: "unknown rpc" } });
    },
    get lastEntriesLimit() {
      return lastEntriesLimit;
    },
    get lastRpc() {
      return lastRpc;
    },
    get ledgerSelectWide() {
      return ledgerSelectWide;
    },
  };
}

describe("loadLedger", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses household_ledger_balances RPC and bounds recent entry reads", async () => {
    const client = makeLedgerClient({
      balanceRows: [
        { person_id: "p-adult", balance_pence: 0 },
        { person_id: "p-child", balance_pence: 350 },
      ],
      entries: [
        {
          id: "e1",
          household_id: "h1",
          person_id: "p-child",
          amount_pence: 350,
          note: "Tenner",
          created_at: "2026-12-12T12:00:00.000Z",
        },
      ],
    });

    const result = await loadLedger(client as never, "h1");

    expect(client.lastRpc).toEqual({
      name: "household_ledger_balances",
      args: { p_household_id: "h1" },
    });
    expect(client.lastEntriesLimit).toBe(LEDGER_RECENT_ENTRIES_LIMIT);
    expect(client.ledgerSelectWide).toBe(false);
    expect(result.fault).toBeNull();
    expect(result.balances).toEqual([
      { personId: "p-adult", personName: "Parent", balancePence: 0 },
      { personId: "p-child", personName: "Child", balancePence: 350 },
    ]);
    expect(result.recentEntries).toHaveLength(1);
  });

  it("handles zero and negative balances from SQL", async () => {
    const client = makeLedgerClient({
      balanceRows: [
        { person_id: "p-adult", balance_pence: -120 },
        { person_id: "p-child", balance_pence: 0 },
      ],
      entries: [],
    });

    const result = await loadLedger(client as never, "h1");
    expect(result.balances.map((b) => b.balancePence)).toEqual([-120, 0]);
  });

  it("returns fault when balances RPC fails", async () => {
    const client = makeLedgerClient({ balanceRows: [], entries: [] });
    const failing = {
      ...client,
      rpc: (name: string) =>
        name === "household_ledger_balances"
          ? Promise.resolve({ data: null, error: { message: "denied" } })
          : Promise.resolve({ data: null, error: null }),
    };

    const result = await loadLedger(failing as never, "h1");
    expect(result.fault).toMatch(/iou ledger/i);
    expect(result.balances).toEqual([]);
  });
});

describe("loadKidPersonLedgerBalance", () => {
  it("calls person_ledger_balance RPC instead of scanning rows", async () => {
    const client = makeLedgerClient({
      balanceRows: [{ person_id: "p-child", balance_pence: 150 }],
      entries: [],
    });

    const balance = await loadKidPersonLedgerBalance(
      client as never,
      "h1",
      "p-child"
    );

    expect(balance).toBe(150);
    expect(client.lastRpc).toEqual({
      name: "person_ledger_balance",
      args: { p_household_id: "h1", p_person_id: "p-child" },
    });
  });

  it("returns null when RPC errors", async () => {
    const client = makeLedgerClient({ balanceRows: [], entries: [] });
    const failing = {
      ...client,
      rpc: () => Promise.resolve({ data: null, error: { message: "fail" } }),
    };

    const balance = await loadKidPersonLedgerBalance(
      failing as never,
      "h1",
      "p-child"
    );
    expect(balance).toBeNull();
  });
});