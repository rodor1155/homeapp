import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import Stripe from "stripe";
import {
  createStripeClient,
  isStripeConfigured,
  loadSubscription,
  SUBSCRIPTION_SELECT,
  type SubscriptionRow,
} from "@/lib/billing";
import {
  revokeAppleSignInForUser,
  type AppleRevocationResult,
} from "@/lib/apple-auth";
import { loadActiveAppStoreSubscription } from "@/lib/appstore/subscriptions";
import {
  classifyHouseholdMemberships,
  sameHouseholdIdSet,
  sortHouseholdIds,
} from "@/lib/account-deletion-snapshot";
import { createAdminClient } from "@/lib/supabase-admin";

const TERMINAL_STRIPE_STATUSES = new Set(["canceled", "incomplete_expired"]);

type MembershipRow = {
  household_id: string;
  role: string;
  created_at: string;
};

type HouseholdRow = {
  id: string;
  name: string;
};

type MemberEmailRow = {
  user_id: string;
  email: string | null;
};

export class AccountDeletionError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable = true) {
    super(message);
    this.name = "AccountDeletionError";
    this.retryable = retryable;
  }
}

export type StripeDeletionResult = {
  householdId: string;
  subscriptionId: string | null;
  action:
    | "canceled"
    | "already_canceled"
    | "no_subscription"
    | "kept_for_shared_household";
  error?: string;
};

export type DeletionReport = {
  soleHouseholdsDeleted: string[];
  sharedHouseholdsLeft: string[];
  stripe: StripeDeletionResult[];
  /** Sign in with Apple token revocation (Guideline 5.1.1(v)). */
  apple: AppleRevocationResult;
};

export type AccountDeletionHouseholdPreview = {
  id: string;
  name: string;
  soleMember: boolean;
  otherMemberCount: number;
  userRole: string;
  cancelSubscription: boolean;
  /** A running App Store subscription — only Apple can cancel those. */
  appStoreSubscription: boolean;
  nextOwnerLabel: string | null;
};

export type AccountDeletionPreview = {
  households: AccountDeletionHouseholdPreview[];
};

type DeletionPendingRow = {
  user_id: string;
  sole_household_ids: string[];
  shared_household_ids: string[];
  stripe_done: boolean;
  apple_done: boolean;
  sole_memberships_removed: boolean;
};

const MEMBERSHIP_CHANGED_DELETION_MESSAGE =
  "Your household memberships changed during account deletion. Please try again.";

/** What deleting this account would do — computed server-side for the UI. */
export async function loadAccountDeletionPreview(
  userId: string
): Promise<AccountDeletionPreview> {
  const admin = createAdminClient();
  const memberships = await loadMemberships(admin, userId);
  if (memberships.length === 0) return { households: [] };

  const householdIds = memberships.map((row) => row.household_id);
  const { data: households, error } = await admin
    .from("households")
    .select("id, name")
    .in("id", householdIds);
  if (error) throw new Error(error.message);

  const householdById = new Map(
    ((households as HouseholdRow[] | null) ?? []).map((row) => [row.id, row])
  );

  const soleIds = await soleMemberHouseholdIds(admin, userId);
  const soleSet = new Set(soleIds);

  const previews: AccountDeletionHouseholdPreview[] = [];

  for (const membership of memberships) {
    const household = householdById.get(membership.household_id);
    if (!household) continue;

    const soleMember = soleSet.has(membership.household_id);
    const members = await loadHouseholdMemberRows(admin, membership.household_id);
    const otherMemberCount = members.filter((row) => row.user_id !== userId).length;

    let cancelSubscription = false;
    let appStoreSubscription = false;
    if (soleMember) {
      const subscription = await loadSubscription(membership.household_id);
      cancelSubscription = subscriptionNeedsCancellation(subscription);
      try {
        appStoreSubscription =
          (await loadActiveAppStoreSubscription(membership.household_id)) !== null;
      } catch (error) {
        // A read failure must not block the preview: warn and carry on as if
        // there were no App Store subscription to warn about.
        console.warn(
          "[account-deletion] could not read the App Store subscription",
          error instanceof Error ? error.message : error
        );
      }
    }

    let nextOwnerLabel: string | null = null;
    if (
      !soleMember &&
      membership.role === "owner" &&
      otherMemberCount > 0
    ) {
      nextOwnerLabel = await longestStandingMemberLabel(
        admin,
        membership.household_id,
        userId
      );
    }

    previews.push({
      id: household.id,
      name: household.name,
      soleMember,
      otherMemberCount,
      userRole: membership.role,
      cancelSubscription,
      appStoreSubscription,
      nextOwnerLabel,
    });
  }

  return { households: previews };
}

/** Deletes a user and everything that dies with them. Throws on abort. */
export async function deleteAccountForUser(
  userId: string
): Promise<DeletionReport> {
  const admin = createAdminClient();

  const membershipIds = (await loadMemberships(admin, userId)).map(
    (row) => row.household_id
  );
  const classified = await classifyMembershipsForUser(admin, userId, membershipIds);
  const pending = await ensureDeletionPending(admin, userId, classified);

  const soleIds = sortHouseholdIds(pending.sole_household_ids);
  const sharedIds = sortHouseholdIds(pending.shared_household_ids);

  const stripe: StripeDeletionResult[] = [];

  if (!pending.stripe_done) {
    for (const householdId of soleIds) {
      stripe.push(await cancelHouseholdSubscription(admin, householdId));
    }
    for (const householdId of sharedIds) {
      const subscription = await loadSubscription(householdId);
      if (subscription?.stripe_subscription_id) {
        stripe.push({
          householdId,
          subscriptionId: subscription.stripe_subscription_id,
          action: "kept_for_shared_household",
        });
      }
    }
    await updateDeletionPending(admin, userId, { stripe_done: true });
  } else {
    for (const householdId of soleIds) {
      stripe.push({
        householdId,
        subscriptionId: null,
        action: "no_subscription",
      });
    }
    for (const householdId of sharedIds) {
      const subscription = await loadSubscription(householdId);
      if (subscription?.stripe_subscription_id) {
        stripe.push({
          householdId,
          subscriptionId: subscription.stripe_subscription_id,
          action: "kept_for_shared_household",
        });
      }
    }
  }

  let apple: AppleRevocationResult;
  if (!pending.apple_done) {
    apple = await revokeAppleSignInForUser(admin, userId);
    await updateDeletionPending(admin, userId, { apple_done: true });
  } else {
    apple = { action: "no_token" };
  }

  if (!pending.sole_memberships_removed) {
    const { error: soleError } = await admin.rpc(
      "remove_account_deletion_sole_memberships",
      {
        p_user_id: userId,
        p_sole_household_ids: soleIds,
      }
    );
    if (soleError) {
      throw new AccountDeletionError(
        soleError.message.includes("sole-member") ||
        soleError.message.includes("membership changed")
          ? MEMBERSHIP_CHANGED_DELETION_MESSAGE
          : soleError.message,
        true
      );
    }
    await updateDeletionPending(admin, userId, {
      sole_memberships_removed: true,
    });
  }

  const { error: recheckError } = await admin.rpc(
    "recheck_account_deletion_shared_memberships",
    {
      p_user_id: userId,
      p_expected_shared_ids: sharedIds,
    }
  );
  if (recheckError) {
    throw new AccountDeletionError(
      recheckError.message.includes("membership changed") ||
      recheckError.message.includes("shared household")
        ? MEMBERSHIP_CHANGED_DELETION_MESSAGE
        : recheckError.message,
      true
    );
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
  if (deleteError) {
    throw new AccountDeletionError(deleteError.message);
  }

  await admin.from("deletion_pending").delete().eq("user_id", userId);

  const { count: remainingMemberships } = await admin
    .from("household_members")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);
  if ((remainingMemberships ?? 0) > 0) {
    throw new AccountDeletionError(
      "Account deletion did not complete. Please try again.",
      true
    );
  }

  for (const householdId of soleIds) {
    const { data: household } = await admin
      .from("households")
      .select("id")
      .eq("id", householdId)
      .maybeSingle();
    if (household) {
      throw new AccountDeletionError(
        "Account deletion did not complete. Please try again.",
        true
      );
    }
  }

  return {
    soleHouseholdsDeleted: soleIds,
    sharedHouseholdsLeft: sharedIds,
    stripe,
    apple,
  };
}

async function classifyMembershipsForUser(
  admin: SupabaseClient,
  userId: string,
  membershipHouseholdIds: string[]
): Promise<{ soleHouseholdIds: string[]; sharedHouseholdIds: string[] }> {
  if (membershipHouseholdIds.length === 0) {
    return { soleHouseholdIds: [], sharedHouseholdIds: [] };
  }

  const { data: others, error } = await admin
    .from("household_members")
    .select("household_id")
    .in("household_id", membershipHouseholdIds)
    .neq("user_id", userId);
  if (error) throw new AccountDeletionError(error.message);

  return classifyHouseholdMemberships(
    membershipHouseholdIds,
    (others ?? []).map((row) => row.household_id as string)
  );
}

async function loadDeletionPending(
  admin: SupabaseClient,
  userId: string
): Promise<DeletionPendingRow | null> {
  const { data, error } = await admin
    .from("deletion_pending")
    .select(
      "user_id, sole_household_ids, shared_household_ids, stripe_done, apple_done, sole_memberships_removed"
    )
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    if (isMissingDeletionPendingRelation(error.message)) {
      throw new AccountDeletionError(
        "Account deletion is not ready yet (database migration pending). Please try again later.",
        false
      );
    }
    throw new AccountDeletionError(error.message);
  }
  return (data as DeletionPendingRow | null) ?? null;
}

async function ensureDeletionPending(
  admin: SupabaseClient,
  userId: string,
  classified: { soleHouseholdIds: string[]; sharedHouseholdIds: string[] }
): Promise<DeletionPendingRow> {
  const existing = await loadDeletionPending(admin, userId);
  if (existing) {
    if (
      !sameHouseholdIdSet(existing.sole_household_ids, classified.soleHouseholdIds) ||
      !sameHouseholdIdSet(
        existing.shared_household_ids,
        classified.sharedHouseholdIds
      )
    ) {
      throw new AccountDeletionError(MEMBERSHIP_CHANGED_DELETION_MESSAGE, true);
    }
    return existing;
  }

  const { data, error } = await admin
    .from("deletion_pending")
    .insert({
      user_id: userId,
      sole_household_ids: classified.soleHouseholdIds,
      shared_household_ids: classified.sharedHouseholdIds,
    })
    .select(
      "user_id, sole_household_ids, shared_household_ids, stripe_done, apple_done, sole_memberships_removed"
    )
    .single();
  if (error) throw new AccountDeletionError(error.message);
  return data as DeletionPendingRow;
}

async function updateDeletionPending(
  admin: SupabaseClient,
  userId: string,
  patch: Partial<
    Pick<
      DeletionPendingRow,
      "stripe_done" | "apple_done" | "sole_memberships_removed"
    >
  >
): Promise<void> {
  const { error } = await admin
    .from("deletion_pending")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (error) throw new AccountDeletionError(error.message);
}

function isMissingDeletionPendingRelation(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("deletion_pending") &&
    (lower.includes("does not exist") || lower.includes("could not find"))
  );
}

async function loadMemberships(
  admin: SupabaseClient,
  userId: string
): Promise<MembershipRow[]> {
  const { data, error } = await admin
    .from("household_members")
    .select("household_id, role, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error) throw new AccountDeletionError(error.message);
  return (data as MembershipRow[]) ?? [];
}

async function soleMemberHouseholdIds(
  admin: SupabaseClient,
  userId: string
): Promise<string[]> {
  const memberships = await loadMemberships(admin, userId);
  const ids = memberships.map((row) => row.household_id);
  if (ids.length === 0) return [];

  const { data: others, error } = await admin
    .from("household_members")
    .select("household_id")
    .in("household_id", ids)
    .neq("user_id", userId);
  if (error) throw new AccountDeletionError(error.message);

  const shared = new Set(
    (others ?? []).map((row) => row.household_id as string)
  );
  return ids.filter((id) => !shared.has(id));
}

async function loadHouseholdMemberRows(
  admin: SupabaseClient,
  householdId: string
): Promise<Array<{ user_id: string; role: string; created_at: string }>> {
  const { data, error } = await admin
    .from("household_members")
    .select("user_id, role, created_at")
    .eq("household_id", householdId)
    .order("created_at", { ascending: true });
  if (error) throw new AccountDeletionError(error.message);
  return (data as Array<{ user_id: string; role: string; created_at: string }>) ?? [];
}

async function longestStandingMemberLabel(
  admin: SupabaseClient,
  householdId: string,
  excludeUserId: string
): Promise<string | null> {
  const members = await loadHouseholdMemberRows(admin, householdId);
  const next = members.find((row) => row.user_id !== excludeUserId);
  if (!next) return null;

  const { data: emails } = await admin.rpc("household_member_emails", {
    p_household_id: householdId,
  });
  const email =
    ((emails as MemberEmailRow[] | null) ?? []).find(
      (row) => row.user_id === next.user_id
    )?.email ?? null;

  const { data: person } = await admin
    .from("household_people")
    .select("name")
    .eq("household_id", householdId)
    .eq("user_id", next.user_id)
    .maybeSingle();

  if (person?.name) return person.name as string;
  if (email) return emailLocalPart(email);
  return "another member";
}

function emailLocalPart(email: string): string {
  const at = email.indexOf("@");
  return at === -1 ? email : email.slice(0, at);
}

function subscriptionNeedsCancellation(
  subscription: SubscriptionRow | null
): boolean {
  if (!subscription?.stripe_subscription_id) return false;
  return !TERMINAL_STRIPE_STATUSES.has(subscription.status);
}

async function cancelHouseholdSubscription(
  admin: SupabaseClient,
  householdId: string
): Promise<StripeDeletionResult> {
  const { data, error } = await admin
    .from("subscriptions")
    .select(SUBSCRIPTION_SELECT)
    .eq("household_id", householdId)
    .maybeSingle();
  if (error) throw new AccountDeletionError(error.message);

  const subscription = (data as SubscriptionRow | null) ?? null;
  const subscriptionId = subscription?.stripe_subscription_id ?? null;

  if (!subscription || !subscriptionId) {
    return {
      householdId,
      subscriptionId,
      action: "no_subscription",
    };
  }

  if (TERMINAL_STRIPE_STATUSES.has(subscription.status)) {
    return {
      householdId,
      subscriptionId,
      action: "already_canceled",
    };
  }

  if (!isStripeConfigured()) {
    console.error(
      `[account-deletion] active subscription ${subscriptionId} for household ${householdId} but billing is not configured`
    );
    throw new AccountDeletionError(
      "We could not cancel your subscription automatically. Please contact support before deleting your account.",
      false
    );
  }

  const stripe = createStripeClient();
  try {
    await stripe.subscriptions.cancel(subscriptionId);
    return { householdId, subscriptionId, action: "canceled" };
  } catch (e) {
    if (isStripeMissingResource(e)) {
      return { householdId, subscriptionId, action: "already_canceled" };
    }
    const message =
      e instanceof Error ? e.message : "Could not cancel your subscription.";
    throw new AccountDeletionError(
      `${message} Please try again in a moment.`,
      true
    );
  }
}

function isStripeMissingResource(error: unknown): boolean {
  if (error instanceof Stripe.errors.StripeError) {
    return error.code === "resource_missing";
  }
  return false;
}
