"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PLAN_REQUIRED } from "@/lib/gated-inserts";
import {
  parseLondonDateTimeLocal,
  validateHouseRequestDecisionNote,
} from "@/lib/ask-home";
import { queryActiveMembership } from "@/lib/household";
import { createClient } from "@/lib/supabase-server";

export type AskHomeState = { error?: string; ok?: boolean } | undefined;

const ASK_HOME_PLAN_MESSAGE =
  "Ask Home is part of Hearth Household when an adult starts a request.";

const REVALIDATE_PATHS = ["/requests", "/hub", "/dashboard", "/family"] as const;

async function resolveHousehold(supabase: SupabaseClient) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/sign-in");
  const { data: membership } = await queryActiveMembership(supabase, user.id);
  if (!membership) {
    return { error: "No household found for your account." as const };
  }
  return { householdId: membership.household_id as string };
}

function text(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function friendlyRpcError(message: string): string {
  if (message.includes(PLAN_REQUIRED)) {
    return ASK_HOME_PLAN_MESSAGE;
  }
  if (message.includes("not signed in")) {
    return "You’re signed out — sign in and try again.";
  }
  if (message.includes("Only an adult")) {
    return "Only an adult in the household can decide requests.";
  }
  if (message.includes("already been decided")) {
    return "That request was already decided.";
  }
  if (message.includes("Request not found")) {
    return "We couldn’t find that request — it may have been withdrawn.";
  }
  return message;
}

function revalidateAskHome() {
  for (const path of REVALIDATE_PATHS) {
    revalidatePath(path);
  }
}

export type DecideRequestInput = {
  requestId: string;
  status: "approved" | "declined";
  note?: string | null;
  approvedBackBy?: string | null;
};

export async function decideRequest(
  input: DecideRequestInput
): Promise<AskHomeState> {
  const requestId = input.requestId?.trim();
  if (!requestId) return { error: "Missing request." };
  if (input.status !== "approved" && input.status !== "declined") {
    return { error: "That isn’t a valid decision." };
  }

  const supabase = await createClient();
  const caller = await resolveHousehold(supabase);
  if ("error" in caller) return { error: caller.error };

  const decisionNote = validateHouseRequestDecisionNote(input.note);
  if (!decisionNote.ok) return { error: decisionNote.error };

  const { error } = await supabase.rpc("decide_house_request", {
    p_request_id: requestId,
    p_status: input.status,
    p_note: decisionNote.note,
    p_approved_back_by: input.approvedBackBy?.trim() || null,
  });

  if (error) return { error: friendlyRpcError(error.message) };

  revalidateAskHome();
  return { ok: true };
}

export async function cancelRequest(input: {
  requestId: string;
}): Promise<AskHomeState> {
  const requestId = input.requestId?.trim();
  if (!requestId) return { error: "Missing request." };

  const supabase = await createClient();
  const caller = await resolveHousehold(supabase);
  if ("error" in caller) return { error: caller.error };

  const { error } = await supabase.rpc("cancel_house_request", {
    p_request_id: requestId,
  });

  if (error) return { error: friendlyRpcError(error.message) };

  revalidateAskHome();
  return { ok: true };
}

export async function approveHouseRequest(
  _prev: AskHomeState,
  formData: FormData
): Promise<AskHomeState> {
  return decideRequest({
    requestId: text(formData, "request_id"),
    status: "approved",
  });
}

export async function declineHouseRequest(
  _prev: AskHomeState,
  formData: FormData
): Promise<AskHomeState> {
  return decideRequest({
    requestId: text(formData, "request_id"),
    status: "declined",
  });
}

/** Approve with changed back-by time and optional adult note (Change flow). */
export async function approveHouseRequestWithTerms(
  _prev: AskHomeState,
  formData: FormData
): Promise<AskHomeState> {
  const requestId = text(formData, "request_id");
  const backLocal = text(formData, "approved_back_by");
  const note = text(formData, "decision_note") || null;

  const approvedBackBy = backLocal ? parseLondonDateTimeLocal(backLocal) : null;
  if (backLocal && !approvedBackBy) {
    return { error: "Pick a valid back-by time." };
  }

  return decideRequest({
    requestId,
    status: "approved",
    note,
    approvedBackBy,
  });
}