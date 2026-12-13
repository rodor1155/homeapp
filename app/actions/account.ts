"use server";

import { redirect } from "next/navigation";
import {
  AccountDeletionError,
  deleteAccountForUser,
} from "@/lib/account-deletion";
import {
  accountDeletedFollowUpQuery,
  deletionStepUpError,
  PASSWORD_WRONG_DELETION_MESSAGE,
  requiresPasswordStepUp,
} from "@/lib/account-deletion-step-up";
import { createClient } from "@/lib/supabase-server";

export type DeleteAccountState = { error?: string } | undefined;

/** The word the user has to type. A "use server" module can only export async
 *  functions, so DeleteAccountPanel keeps its own copy of this. */
const CONFIRMATION = "DELETE";

export async function deleteAccount(
  confirmText: string,
  password?: string
): Promise<DeleteAccountState> {
  if (confirmText.trim() !== CONFIRMATION) {
    return { error: `Type ${CONFIRMATION} to confirm.` };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/sign-in");

  const stepUpError = deletionStepUpError({
    lastSignInAt: user.last_sign_in_at,
    identities: user.identities,
    password,
  });
  if (stepUpError) return { error: stepUpError };

  if (requiresPasswordStepUp(user.identities)) {
    const email = user.email?.trim().toLowerCase();
    if (!email) {
      return {
        error:
          "We could not verify your password for this account. Please contact support.",
      };
    }
    const { error: passwordError } = await supabase.auth.signInWithPassword({
      email,
      password: password!.trim(),
    });
    if (passwordError) {
      return { error: PASSWORD_WRONG_DELETION_MESSAGE };
    }
  }

  let report;
  try {
    report = await deleteAccountForUser(user.id);
  } catch (e) {
    if (e instanceof AccountDeletionError) {
      return { error: e.message };
    }
    console.error(`[account] deletion failed for ${user.id}`, e);
    return {
      error: "Something went wrong while deleting your account. Please try again.",
    };
  }

  const { error: signOutError } = await supabase.auth.signOut();
  if (signOutError) {
    console.error(
      `[account] user ${user.id} deleted but sign-out failed: ${signOutError.message}`
    );
  }

  const followUp = accountDeletedFollowUpQuery(
    report.apple,
    signOutError == null
  );
  redirect(`/account-deleted${followUp ?? ""}`);
}