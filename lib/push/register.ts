import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { queryActiveMembership } from "@/lib/household";
import { isValidPushToken, normalisePushToken } from "@/lib/push/token";
import { createAdminClient } from "@/lib/supabase-admin";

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

  // Upsert on token via service role so a device moving between accounts does not
  // trip RLS on another user's row; caller identity is fixed above.
  const { error } = await createAdminClient().from("push_devices").upsert(row, {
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