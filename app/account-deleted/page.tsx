import Link from "next/link";
import ClearOfflineCacheOnMount from "@/components/ClearOfflineCacheOnMount";
import AppMark from "@/components/AppMark";
import { LedgerPage, Wordmark } from "@/components/ui";
import { appTitle } from "@/lib/brand";

export const metadata = {
  title: appTitle("Account deleted"),
  description: "Your Hearth account and data have been deleted.",
};

export default async function AccountDeletedPage(
  props: PageProps<"/account-deleted">
) {
  const { followup, session } = await props.searchParams;
  const showAppleFollowUp = followup === "apple";
  const showSessionFollowUp = session === "uncleared";

  return (
    <div className="min-h-dvh bg-paper">
      <ClearOfflineCacheOnMount />
      <LedgerPage size="reading" center>
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="flex items-center gap-2.5">
            <AppMark size="sm" />
            <Wordmark className="text-lg" />
          </div>
          <h1 className="font-display text-2xl text-ink">Account deleted</h1>
          <p className="text-sm leading-relaxed text-ink-soft">
            Your account and data have been deleted. You can close this page, or
            create a new account if you want to start again.
          </p>
          {showAppleFollowUp ? (
            <p className="text-sm leading-relaxed text-ink-soft" role="status">
              We could not confirm that Hearth was removed from your Apple
              Account automatically. On your iPhone or at appleid.apple.com,
              check Settings › Apple Account › Sign-In &amp; Security › Apps
              Using Apple Account and remove Hearth Home if it is still listed.
            </p>
          ) : null}
          {showSessionFollowUp ? (
            <p className="text-sm leading-relaxed text-ink-soft" role="status">
              This browser may still show you as signed in. Close this tab or
              clear site data for Hearth if anything still opens without asking
              you to sign in.
            </p>
          ) : null}
          <Link href="/sign-up" className="btn min-h-11 px-6">
            Create a new account
          </Link>
          <Link href="/" className="text-action text-sm">
            Back to Hearth
          </Link>
        </div>
      </LedgerPage>
    </div>
  );
}