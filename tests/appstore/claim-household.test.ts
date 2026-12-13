import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { resolveHouseholdForTransaction } from "@/lib/appstore/claim-household";
import type { AppStoreSubscriptionRow } from "@/lib/appstore/entitlement";
import { HOUSEHOLD_ID, MONTHLY, transactionPayload } from "./fixtures";

const OTHER_HOUSEHOLD = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
const TOKEN_OTHER = "b2c3d4e5-f6a7-8901-bcde-f12345678901";

function existingRow(householdId: string): AppStoreSubscriptionRow {
  return {
    original_transaction_id: "orig-1",
    household_id: householdId,
    product_id: MONTHLY,
    environment: "Sandbox",
    status: "active",
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    grace_period_expires_at: null,
    revoked_at: null,
    auto_renew: true,
    last_transaction_id: "t1",
    app_account_token: householdId,
    last_notification_type: null,
    last_notification_subtype: null,
    last_event_at: new Date().toISOString(),
    submitted_by: null,
  };
}

function adminWithHouseholds(ids: Set<string>): SupabaseClient {
  return {
    from: (table: string) => {
      if (table !== "households") throw new Error(table);
      return {
        select: () => ({
          eq: (_col: string, val: string) => ({
            maybeSingle: async () => ({
              data: ids.has(val) ? { id: val } : null,
              error: null,
            }),
          }),
        }),
      };
    },
  } as unknown as SupabaseClient;
}

describe("resolveHouseholdForTransaction", () => {
  it("rejects when the caller has no household", async () => {
    const admin = adminWithHouseholds(new Set());
    const result = await resolveHouseholdForTransaction(
      admin,
      transactionPayload(),
      [],
      null
    );
    expect(result).toEqual({ ok: false, reason: "no_membership" });
  });

  it("rejects when a row is owned by another household", async () => {
    const admin = adminWithHouseholds(new Set([HOUSEHOLD_ID]));
    const result = await resolveHouseholdForTransaction(
      admin,
      transactionPayload(),
      [HOUSEHOLD_ID],
      existingRow(OTHER_HOUSEHOLD)
    );
    expect(result).toEqual({ ok: false, reason: "linked_elsewhere" });
  });

  it("rejects when appAccountToken names an existing household the member is not in", async () => {
    const admin = adminWithHouseholds(new Set([TOKEN_OTHER, HOUSEHOLD_ID]));
    const result = await resolveHouseholdForTransaction(
      admin,
      transactionPayload({ appAccountToken: TOKEN_OTHER }),
      [HOUSEHOLD_ID],
      null
    );
    expect(result).toEqual({ ok: false, reason: "linked_elsewhere" });
  });

  it("keeps the owning household when the member belongs to it", async () => {
    const admin = adminWithHouseholds(new Set([HOUSEHOLD_ID]));
    const result = await resolveHouseholdForTransaction(
      admin,
      transactionPayload(),
      [HOUSEHOLD_ID],
      existingRow(HOUSEHOLD_ID)
    );
    expect(result).toEqual({ ok: true, householdId: HOUSEHOLD_ID });
  });

  it("uses appAccountToken when the member belongs to that household", async () => {
    const admin = adminWithHouseholds(new Set([HOUSEHOLD_ID]));
    const result = await resolveHouseholdForTransaction(
      admin,
      transactionPayload({ appAccountToken: HOUSEHOLD_ID }),
      [HOUSEHOLD_ID, OTHER_HOUSEHOLD],
      null
    );
    expect(result).toEqual({ ok: true, householdId: HOUSEHOLD_ID });
  });

  it("falls back to the active household when there is no token", async () => {
    const admin = adminWithHouseholds(new Set([HOUSEHOLD_ID]));
    const result = await resolveHouseholdForTransaction(
      admin,
      transactionPayload(),
      [HOUSEHOLD_ID],
      null
    );
    expect(result).toEqual({ ok: true, householdId: HOUSEHOLD_ID });
  });
});