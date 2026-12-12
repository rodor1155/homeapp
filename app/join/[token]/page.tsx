import { notFound } from "next/navigation";
import PreAppShell from "@/components/PreAppShell";
import type { JoinView } from "@/components/invite/JoinHouseholdContent";
import { isEmailVerified } from "@/lib/auth-email";
import { loadInviteLinkPreview } from "@/lib/invite-links";
import { createClient } from "@/lib/supabase-server";
import { appTitle } from "@/lib/brand";
import JoinPageClient from "./JoinPageClient";

export const metadata = {
  title: appTitle("Join household"),
  robots: { index: false, follow: false },
};

export default async function JoinPage(props: PageProps<"/join/[token]">) {
  const { token } = await props.params;
  const supabase = await createClient();
  const preview = await loadInviteLinkPreview(supabase, token);
  if (!preview) notFound();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const joinPath = `/join/${token}`;

  let view: JoinView;
  if (user && !isEmailVerified(user)) {
    view = "email-unverified";
  } else if (user && preview.already_member) {
    view = "already-member";
  } else if (preview.status !== "valid") {
    view = preview.status;
  } else if (!user) {
    view = "signed-out";
  } else {
    view = "confirm";
  }

  const clientPreview =
    view === "email-unverified"
      ? {
          household_name: "",
          invited_by_name: "",
          expires_at: preview.expires_at,
          status: preview.status,
          already_member: false,
        }
      : preview;

  return (
    <PreAppShell>
      <JoinPageClient
        view={view}
        preview={clientPreview}
        joinPath={joinPath}
        token={token}
      />
    </PreAppShell>
  );
}
