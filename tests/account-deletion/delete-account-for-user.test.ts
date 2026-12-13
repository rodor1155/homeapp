import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SOLE_HH = "11111111-1111-1111-1111-111111111111";
const SHARED_HH = "22222222-2222-2222-2222-222222222222";
const USER_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

type PendingRow = {
  user_id: string;
  sole_household_ids: string[];
  shared_household_ids: string[];
  stripe_done: boolean;
  apple_done: boolean;
  sole_memberships_removed: boolean;
};

const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
let membershipsAtAuthDelete: typeof membershipRows | null = null;

const deleteUser = vi.fn(async (userId: string) => {
  membershipsAtAuthDelete = [...membershipRows];
  membershipRows = membershipRows.filter((r) => r.user_id !== userId);
  return { error: null };
});
let pendingRow: PendingRow | null = null;
let membershipRows: Array<{ household_id: string; user_id: string }> = [
  { household_id: SOLE_HH, user_id: USER_ID },
  { household_id: SHARED_HH, user_id: USER_ID },
  { household_id: SHARED_HH, user_id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" },
];

function from(table: string) {
  const api = {
    select: () => api,
    eq: () => api,
    neq: () => api,
    in: () => api,
    order: () => api,
    maybeSingle: async () => ({ data: null, error: null }),
    single: async () => ({ data: null, error: null }),
    insert: () => api,
    update: () => api,
    delete: () => api,
  };

  if (table === "household_members") {
    return {
      select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
        if (opts?.head) {
          return {
            eq: async () => ({
              count: membershipRows.filter((r) => r.user_id === USER_ID).length,
              error: null,
            }),
          };
        }
        const chain = {
          eq: (col: string, val: string) => ({
            order: async () => {
              if (col === "user_id") {
                return {
                  data: membershipRows
                    .filter((r) => r.user_id === val)
                    .map((r) => ({
                      household_id: r.household_id,
                      role: "member",
                      created_at: "2020-01-01T00:00:00Z",
                    })),
                  error: null,
                };
              }
              return { data: [], error: null };
            },
          }),
          in: (_col: string, ids: string[]) => ({
            neq: async (_c: string, uid: string) => ({
              data: membershipRows
                .filter(
                  (r) => ids.includes(r.household_id) && r.user_id !== uid
                )
                .map((r) => ({ household_id: r.household_id })),
              error: null,
            }),
          }),
        };
        return chain;
      },
    };
  }

  if (table === "deletion_pending") {
    return {
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: pendingRow, error: null }),
        }),
      }),
      insert: (row: Omit<PendingRow, "stripe_done" | "apple_done" | "sole_memberships_removed">) => ({
        select: () => ({
          single: async () => {
            pendingRow = {
              ...row,
              stripe_done: false,
              apple_done: false,
              sole_memberships_removed: false,
            };
            return { data: pendingRow, error: null };
          },
        }),
      }),
      update: (patch: Partial<PendingRow>) => ({
        eq: async () => {
          if (pendingRow) pendingRow = { ...pendingRow, ...patch };
          return { error: null };
        },
      }),
      delete: () => ({
        eq: async () => {
          pendingRow = null;
          return { error: null };
        },
      }),
    };
  }

  if (table === "households") {
    return {
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    };
  }

  if (table === "subscriptions") {
    return {
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    };
  }

  return api;
}

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      if (fn === "remove_account_deletion_sole_memberships") {
        membershipRows = membershipRows.filter(
          (row) =>
            !(
              row.user_id === USER_ID &&
              (args.p_sole_household_ids as string[]).includes(row.household_id)
            )
        );
      }
      return { data: null, error: null };
    },
    auth: { admin: { deleteUser } },
  }),
}));

vi.mock("@/lib/apple-auth", () => ({
  revokeAppleSignInForUser: async () => ({ action: "not_an_apple_account" as const }),
}));

vi.mock("@/lib/billing", () => ({
  isStripeConfigured: () => false,
  loadSubscription: async () => null,
  SUBSCRIPTION_SELECT: "stripe_subscription_id, status",
}));

describe("deleteAccountForUser (Muse H5 pending + memberships)", () => {
  beforeEach(() => {
    rpcCalls.length = 0;
    membershipsAtAuthDelete = null;
    pendingRow = null;
    membershipRows = [
      { household_id: SOLE_HH, user_id: USER_ID },
      { household_id: SHARED_HH, user_id: USER_ID },
      { household_id: SHARED_HH, user_id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" },
    ];
    deleteUser.mockClear();
  });

  afterEach(() => {
    vi.resetModules();
  });

  it("removes sole memberships before auth delete and preserves shared access until deleteUser", async () => {
    const { deleteAccountForUser } = await import("@/lib/account-deletion");
    await deleteAccountForUser(USER_ID);

    expect(rpcCalls.map((c) => c.fn)).toEqual([
      "remove_account_deletion_sole_memberships",
      "recheck_account_deletion_shared_memberships",
    ]);
    expect(rpcCalls[0]?.args).toMatchObject({
      p_user_id: USER_ID,
      p_sole_household_ids: [SOLE_HH],
    });
    expect(rpcCalls[1]?.args).toMatchObject({
      p_user_id: USER_ID,
      p_expected_shared_ids: [SHARED_HH],
    });

    expect(membershipsAtAuthDelete).toEqual([
      { household_id: SHARED_HH, user_id: USER_ID },
      {
        household_id: SHARED_HH,
        user_id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
      },
    ]);

    expect(deleteUser).toHaveBeenCalledWith(USER_ID);
    expect(pendingRow).toBeNull();
  });

  it("resumes interrupted deletion without re-running the stripe step", async () => {
    pendingRow = {
      user_id: USER_ID,
      sole_household_ids: [SOLE_HH],
      shared_household_ids: [SHARED_HH],
      stripe_done: true,
      apple_done: true,
      sole_memberships_removed: false,
    };

    const { deleteAccountForUser } = await import("@/lib/account-deletion");
    const report = await deleteAccountForUser(USER_ID);

    expect(report.stripe).toEqual([
      { householdId: SOLE_HH, subscriptionId: null, action: "no_subscription" },
    ]);
    expect(pendingRow).toBeNull();
    expect(rpcCalls[0]?.fn).toBe("remove_account_deletion_sole_memberships");
    expect(deleteUser).toHaveBeenCalledOnce();
  });

  it("aborts when live memberships no longer match the pending snapshot", async () => {
    pendingRow = {
      user_id: USER_ID,
      sole_household_ids: [SOLE_HH],
      shared_household_ids: [],
      stripe_done: false,
      apple_done: false,
      sole_memberships_removed: false,
    };

    membershipRows.push({
      household_id: SHARED_HH,
      user_id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
    });
    membershipRows.push({ household_id: SHARED_HH, user_id: USER_ID });

    const { deleteAccountForUser, AccountDeletionError } = await import(
      "@/lib/account-deletion"
    );

    await expect(deleteAccountForUser(USER_ID)).rejects.toBeInstanceOf(
      AccountDeletionError
    );
    expect(deleteUser).not.toHaveBeenCalled();
  });
});