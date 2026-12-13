import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { queryActiveMembership } from "@/lib/household";
import { isValidPushToken, normalisePushToken } from "@/lib/push/token";
import { createAdminClient } from "@/lib/supabase-admin";

export const MAX_ACTIVE_PUSH_DEVICES_PER_USER = 10;

export type RegisterPushDeviceInput = {
  token: string;
  environment: "sandbox" | "production";
  appVersion?: string | null;
  platform?: "ios";
};

export type RegisterPushDeviceResult =
  | { ok: true }
  | { ok: false; error: string; status: number };

export async function registerPushDevice(
  supabase: SupabaseClient,
  userId: string,
  input: RegisterPushDeviceInput
): Promise<RegisterPushDeviceResult> {
  const token = normalisePushToken(input.token);
  if (!isValidPushToken(token)) {
    return { ok: false, error: "Invalid device token.", status: 400 };
  }
  if (input.environment !== "sandbox" && input.environment !== "production") {
    return { ok: false, error: "Invalid environment.", status: 400 };
  }

  const { data: membership } = await queryActiveMembership(supabase, userId);
  const householdId = membership?.household_id ?? null;
  const now = new Date().toISOString();

  const admin = createAdminClient();

  const { data: existing, error: lookupError } = await admin
    .from("push_devices")
    .select("user_id, revoked_at")
    .eq("token", token)
    .maybeSingle();

  if (lookupError) {
    return { ok: false, error: "Could not save the device token.", status: 500 };
  }

  const ownActiveToken =
    existing?.user_id === userId && existing.revoked_at === null;

  if (
    existing &&
    existing.user_id !== userId &&
    existing.revoked_at === null
  ) {
    return {
      ok: false,
      error: "This device token is already registered to another account.",
      status: 409,
    };
  }

  if (!ownActiveToken) {
    const { count, error: countError } = await admin
      .from("push_devices")
      .select("*", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("revoked_at", null);

    if (countError) {
      return { ok: false, error: "Could not save the device token.", status: 500 };
    }

    if ((count ?? 0) >= MAX_ACTIVE_PUSH_DEVICES_PER_USER) {
      return {
        ok: false,
        error: `You can register at most ${MAX_ACTIVE_PUSH_DEVICES_PER_USER} active devices.`,
        status: 429,
      };
    }
  }

  const row = {
    user_id: userId,
    household_id: householdId,
    platform: "ios" as const,
    token,
    environment: input.environment,
    app_version: input.appVersion?.trim() || null,
    last_seen_at: now,
    revoked_at: null,
  };

  const { error } = await admin.from("push_devices").upsert(row, {
    onConflict: "token",
  });

  if (error) {
    return { ok: false, error: "Could not save the device token.", status: 500 };
  }

  return { ok: true };
}

export async function unregisterPushDevice(
  supabase: SupabaseClient,
  userId: string,
  tokenRaw: string
): Promise<RegisterPushDeviceResult> {
  const token = normalisePushToken(tokenRaw);
  if (!isValidPushToken(token)) {
    return { ok: false, error: "Invalid device token.", status: 400 };
  }

  const { error } = await supabase
    .from("push_devices")
    .delete()
    .eq("user_id", userId)
    .eq("token", token);

  if (error) {
    return { ok: false, error: "Could not remove the device token.", status: 500 };
  }

  return { ok: true };
}