import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { AppStoreSubscriptionRow } from "@/lib/appstore/entitlement";
import {
  AppStoreSubscriptionClaimConflict,
  applySubscriptionEvent,
} from "@/lib/appstore/subscriptions";
import { HOUSEHOLD_ID, MONTHLY, transactionPayload } from "./fixtures";

const OTHER_HOUSEHOLD = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
const ORIGINAL_TX = "orig-tx-race-001";

function baseRow(householdId: string): AppStoreSubscriptionRow {
  return {
    original_transaction_id: ORIGINAL_TX,
    household_id: householdId,
    product_id: MONTHLY,
    environment: "Sandbox",
    status: "active",
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    grace_period_expires_at: null,
    revoked_at: null,
    auto_renew: true,
    last_transaction_id: "txn-1",
    app_account_token: householdId,
    last_notification_type: null,
    last_notification_subtype: null,
    last_event_at: new Date().toISOString(),
    submitted_by: "user-a",
  };
}

function event(signedDate: number) {
  return {
    transaction: transactionPayload({
      originalTransactionId: ORIGINAL_TX,
      productId: MONTHLY,
      signedDate,
    }),
    environment: "Sandbox" as const,
  };
}

/** In-memory stand-in for the service-role client on app_store_subscriptions. */
function memoryAdmin(): {
  admin: SupabaseClient;
  rows: Map<string, AppStoreSubscriptionRow>;
} {
  const rows = new Map<string, AppStoreSubscriptionRow>();

  const from = (table: string) => {
    if (table !== "app_store_subscriptions") {
      throw new Error(`unexpected table ${table}`);
    }
    const filters: Record<string, string> = {};
    return {
      select: () => ({
        eq: (col: string, val: string) => {
          filters[col] = val;
          return {
            maybeSingle: async () => {
              const key =
                col === "original_transaction_id"
                  ? val
                  : [...rows.values()].find((r) => r.household_id === val)
                      ?.original_transaction_id;
              if (!key) return { data: null, error: null };
              return { data: rows.get(key) ?? null, error: null };
            },
          };
        },
      }),
      insert: (row: AppStoreSubscriptionRow & { updated_at?: string }) => {
        if (rows.has(row.original_transaction_id)) {
          return {
            error: { code: "23505", message: "duplicate key value" },
          };
        }
        rows.set(row.original_transaction_id, row);
        return { error: null };
      },
      update: (patch: Partial<AppStoreSubscriptionRow> & { updated_at?: string }) => ({
        eq: (col: string, val: string) => {
          filters[col] = val;
          return {
            eq: (col2: string, val2: string) => {
              filters[col2] = val2;
              return {
                select: () => ({
                  maybeSingle: async () => {
                    const id = filters.original_transaction_id;
                    const current = rows.get(id);
                    if (
                      !current ||
                      current.household_id !== filters.household_id
                    ) {
                      return { data: null, error: null };
                    }
                    const next = { ...current, ...patch } as AppStoreSubscriptionRow;
                    rows.set(id, next);
                    return { data: next, error: null };
                  },
                }),
              };
            },
          };
        },
      }),
    };
  };

  return { admin: { from } as unknown as SupabaseClient, rows };
}

describe("applySubscriptionEvent — first claim races", () => {
  it("inserts when no row exists yet", async () => {
    const { admin } = memoryAdmin();
    const result = await applySubscriptionEvent(
      admin,
      event(Date.now()),
      HOUSEHOLD_ID,
      null,
      "user-1"
    );
    expect(result.applied).toBe(true);
    expect(result.row.household_id).toBe(HOUSEHOLD_ID);
  });

  it("rejects a second household when the primary key is already taken", async () => {
    const { admin, rows } = memoryAdmin();
    rows.set(ORIGINAL_TX, baseRow(HOUSEHOLD_ID));

    await expect(
      applySubscriptionEvent(admin, event(Date.now() + 1), OTHER_HOUSEHOLD, null)
    ).rejects.toBeInstanceOf(AppStoreSubscriptionClaimConflict);
  });

  it("lets the same household finish a concurrent first claim and apply a newer event", async () => {
    const { admin, rows } = memoryAdmin();
    rows.set(ORIGINAL_TX, baseRow(HOUSEHOLD_ID));

    const newer = Date.now() + 60_000;
    const result = await applySubscriptionEvent(
      admin,
      event(newer),
      HOUSEHOLD_ID,
      null,
      "user-2"
    );
    expect(result.applied).toBe(true);
    expect(result.row.last_transaction_id).toBeTruthy();
    expect(rows.get(ORIGINAL_TX)?.household_id).toBe(HOUSEHOLD_ID);
  });

  it("updates renewals for the owning household without changing ownership", async () => {
    const { admin, rows } = memoryAdmin();
    const existing = baseRow(HOUSEHOLD_ID);
    rows.set(ORIGINAL_TX, existing);

    const renewalMs = Date.now() + 120_000;
    const result = await applySubscriptionEvent(
      admin,
      event(renewalMs),
      HOUSEHOLD_ID,
      existing,
      "user-1"
    );
    expect(result.applied).toBe(true);
    expect(rows.get(ORIGINAL_TX)?.household_id).toBe(HOUSEHOLD_ID);
  });

  it("refuses to move a subscription when the caller names a different household", async () => {
    const { admin } = memoryAdmin();
    const existing = baseRow(HOUSEHOLD_ID);

    await expect(
      applySubscriptionEvent(admin, event(Date.now() + 1), OTHER_HOUSEHOLD, existing)
    ).rejects.toBeInstanceOf(AppStoreSubscriptionClaimConflict);
  });

  it("allows only one household to win concurrent first claims", async () => {
    const { admin, rows } = memoryAdmin();
    const [first, second] = await Promise.allSettled([
      applySubscriptionEvent(admin, event(1_000), HOUSEHOLD_ID, null, "user-a"),
      applySubscriptionEvent(admin, event(2_000), OTHER_HOUSEHOLD, null, "user-b"),
    ]);

    expect(rows.size).toBe(1);
    const owner = rows.get(ORIGINAL_TX)?.household_id;
    const fulfilled = [first, second].filter((r) => r.status === "fulfilled");
    const rejected = [first, second].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].status === "rejected" && rejected[0].reason).toBeInstanceOf(
      AppStoreSubscriptionClaimConflict
    );
    if (first.status === "fulfilled") {
      expect(owner).toBe(HOUSEHOLD_ID);
    } else {
      expect(owner).toBe(OTHER_HOUSEHOLD);
    }
  });

  it("does not change household_id when applying a renewal for the owner", async () => {
    const { admin, rows } = memoryAdmin();
    rows.set(ORIGINAL_TX, baseRow(HOUSEHOLD_ID));

    await applySubscriptionEvent(
      admin,
      event(Date.now() + 90_000),
      HOUSEHOLD_ID,
      baseRow(HOUSEHOLD_ID),
      "user-1"
    );
    expect(rows.get(ORIGINAL_TX)?.household_id).toBe(HOUSEHOLD_ID);
  });
});