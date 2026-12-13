import type { JWSTransactionDecodedPayload } from "@apple/app-store-server-library";
import type { SupabaseClient } from "@supabase/supabase-js";
import { accountTokenOf } from "@/lib/appstore/entitlement";
import type { AppStoreSubscriptionRow } from "@/lib/appstore/entitlement";
import { householdExists } from "@/lib/appstore/subscriptions";

/**
 * Which household may receive a verified transaction the signed-in member is
 * submitting. Ownership is fixed once a row exists; appAccountToken must match
 * a household the member belongs to when it names an existing household.
 */
export type TransactionHouseholdResolution =
  | { ok: true; householdId: string }
  | { ok: false; reason: "no_membership" | "linked_elsewhere" };

export async function resolveHouseholdForTransaction(
  admin: SupabaseClient,
  transaction: Pick<JWSTransactionDecodedPayload, "appAccountToken">,
  memberHouseholdIds: string[],
  existing: AppStoreSubscriptionRow | null
): Promise<TransactionHouseholdResolution> {
  if (memberHouseholdIds.length === 0) {
    return { ok: false, reason: "no_membership" };
  }

  if (existing) {
    if (!memberHouseholdIds.includes(existing.household_id)) {
      return { ok: false, reason: "linked_elsewhere" };
    }
    return { ok: true, householdId: existing.household_id };
  }

  const token = accountTokenOf(transaction);
  if (token && memberHouseholdIds.includes(token)) {
    return { ok: true, householdId: token };
  }
  if (token && (await householdExists(admin, token))) {
    return { ok: false, reason: "linked_elsewhere" };
  }

  return { ok: true, householdId: memberHouseholdIds[0] };
}