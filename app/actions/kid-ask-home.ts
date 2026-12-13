"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { validateKidHouseRequestInput } from "@/lib/ask-home";
import { isValidKidViewToken } from "@/lib/kid-view";
import { takeToken } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase-admin";

export type KidAskState =
  | { error?: string; ok?: boolean; message?: string }
  | undefined;

const ASK_LIMIT = 5;
const ASK_WINDOW_MS = 60 * 60 * 1000;

/** @visibleForTesting */
export function clientIpFromHeaders(headerList: Headers): string {
  const forwarded = headerList.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headerList.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

const RATE_LIMIT_MESSAGE =
  "You’ve sent a few asks already this hour. Wait a bit, then try again.";

/** @visibleForTesting */
export function friendlyKidRpcError(message: string): string {
  if (message.includes("Invalid link")) {
    return "This link isn’t working. Ask a grown-up to share a fresh one.";
  }
  if (message.includes("Rate limit reached")) {
    return RATE_LIMIT_MESSAGE;
  }
  if (message.includes("Asks are paused")) {
    return "Asks are paused on this link. Ask a grown-up to turn them back on.";
  }
  if (message.includes("too long")) {
    return message;
  }
  if (message.includes("back-by") || message.includes("amount")) {
    return message;
  }
  return "We couldn’t send that just now. Try again in a moment.";
}

export async function submitKidHouseRequest(
  _prev: KidAskState,
  formData: FormData
): Promise<KidAskState> {
  const token = String(formData.get("token") ?? "").trim();
  if (!isValidKidViewToken(token)) {
    return { error: "This link isn’t valid." };
  }

  const headerList = await headers();
  const clientIp = clientIpFromHeaders(headerList);

  if (
    !takeToken(`kid-ask:ip:${clientIp}`, {
      limit: ASK_LIMIT,
      windowMs: ASK_WINDOW_MS,
    })
  ) {
    return { error: RATE_LIMIT_MESSAGE };
  }

  if (
    !takeToken(`kid-ask:${token}`, {
      limit: ASK_LIMIT,
      windowMs: ASK_WINDOW_MS,
    })
  ) {
    return { error: RATE_LIMIT_MESSAGE };
  }

  const parsed = validateKidHouseRequestInput({
    kind: String(formData.get("kind") ?? ""),
    summary: String(formData.get("summary") ?? ""),
    startsAtLocal: String(formData.get("starts_at_local") ?? ""),
    backByLocal: String(formData.get("back_by_local") ?? ""),
    whereTo: String(formData.get("where_to") ?? ""),
    amountPounds: String(formData.get("amount_pounds") ?? ""),
    note: String(formData.get("note") ?? ""),
  });

  if (!parsed.ok) {
    return { error: parsed.error };
  }

  const admin = createAdminClient();
  const { error } = await admin.rpc("create_house_request_for_kid_token", {
    p_token: token,
    p_kind: parsed.kind,
    p_summary: parsed.summary,
    p_starts_at: parsed.starts_at,
    p_back_by: parsed.back_by,
    p_where_to: parsed.where_to,
    p_amount_pence: parsed.amount_pence,
    p_note: parsed.note,
  });

  if (error) {
    return { error: friendlyKidRpcError(error.message) };
  }

  revalidatePath(`/kid/${token}`);
  return { ok: true, message: "Asked. You'll see the answer here." };
}