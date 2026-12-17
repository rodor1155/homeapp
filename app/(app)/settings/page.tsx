import Link from "next/link";
import { ChevronLeft, ChevronRight, PlugZap } from "lucide-react";
import SignOutButton from "@/components/SignOutButton";
import { Card } from "@/components/ui";
import {
  getEntitlements,
  isBillingConfigured,
  isStripeConfigured,
  loadSubscription,
} from "@/lib/billing";
import { requireOnboarded } from "@/lib/household";
import { loadPendingInviteLinks } from "@/lib/invite-links";
import { loadSentInvites } from "@/lib/invites";
import { loadHouseholdMembers } from "@/lib/members";
import { loadAccountDeletionPreview } from "@/lib/account-deletion";
import { requiresPasswordStepUp } from "@/lib/account-deletion-step-up";
import DeleteAccountPanel from "./DeleteAccountPanel";
import HouseholdForm from "./HouseholdForm";
import PeoplePanel from "./PeoplePanel";
import PlanPanel from "./PlanPanel";
import GuestPackPanel from "./GuestPackPanel";
import CalendarFeedPanel from "./CalendarFeedPanel";
import HubDisplayLink from "@/components/HubDisplayLink";
import OfflineCacheStatus from "@/components/OfflineCacheStatus";
import ViewModeToggle from "@/components/ViewModeToggle";
import { loadGuestPack } from "@/lib/guests";
import { appTitle } from "@/lib/brand";

export const metadata = { title: appTitle("Settings") };

export default async function SettingsPage(props: PageProps<"/settings">) {
  const { billing } = await props.searchParams;
  const { supabase, user, household, property } = await requireOnboarded();

  const billingConfigured = isBillingConfigured();
  const [
    members,
    invites,
    inviteLinks,
    entitlements,
    guestPackLoad,
    calendarFeedRes,
    deletionPreview,
  ] = await Promise.all([
    loadHouseholdMembers(supabase, household.id),
    loadSentInvites(supabase, household.id),
    loadPendingInviteLinks(supabase, household.id),
    getEntitlements(household.id, { userEmail: user.email }),
    loadGuestPack(supabase, household.id),
    supabase
      .from("household_calendar_feeds")
      .select("token")
      .eq("household_id", household.id)
      .maybeSingle(),
    loadAccountDeletionPreview(user.id),
  ]);

  const calendarFeedToken =
    calendarFeedRes.error ? null : (calendarFeedRes.data?.token as string | undefined) ?? null;

  // The row is only read for the renewal date on the paid card. A free
  // household has no date to show, and with billing unconfigured there is no
  // row at all — so neither case touches the table.
  const subscription =
    entitlements.source === "stripe"
      ? await loadSubscription(household.id)
      : null;

  const viewerRole =
    members.find((member) => member.user_id === user.id)?.role ?? "member";
  const canManageStripeBilling = viewerRole === "owner";

  return (
    <div className="flex flex-col gap-4">
      <div className="px-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <Link
              href="/dashboard"
              className="text-action inline-flex items-center gap-1 text-sm"
            >
              <ChevronLeft size={15} strokeWidth={2} aria-hidden />
              Home
            </Link>
            <h1 className="mt-1.5 text-2xl">Settings</h1>
            <p className="mt-0.5 truncate text-sm text-ink-soft">
              Signed in as {user.email}
            </p>
          </div>
          <Link href="/dashboard" className="btn-quiet shrink-0">
            Done
          </Link>
        </div>
      </div>

      <Card title="Your household">
        <HouseholdForm
          defaultName={household.name}
          defaultLocale={household.locale}
          defaultAddress={property.address}
          defaultType={property.type ?? ""}
          defaultYearBuilt={property.year_built}
        />
      </Card>

      <Card padding="none">
        <Link href="/emergency" className="flex items-center gap-3 px-4 py-3.5">
          <span
            aria-hidden
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-pill bg-amber/15 text-amber"
          >
            <PlugZap size={17} strokeWidth={1.9} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-ink">
              Emergency plan
            </span>
            <span className="block truncate text-xs text-ink-faint">
              Water, food and a checklist for power cuts and outages
            </span>
          </span>
          <ChevronRight
            size={16}
            strokeWidth={1.9}
            aria-hidden
            className="shrink-0 text-ink-faint"
          />
        </Link>
      </Card>

      <Card title="Plan">
        <PlanPanel
          configured={billingConfigured}
          stripeConfigured={isStripeConfigured()}
          plan={entitlements.plan}
          source={entitlements.source}
          householdId={household.id}
          locale={household.locale}
          periodEnd={
            entitlements.source === "app_store"
              ? entitlements.appStoreAccessEndsAt
              : (subscription?.current_period_end ?? null)
          }
          cancelAtPeriodEnd={
            entitlements.source === "app_store"
              ? entitlements.appStoreAutoRenew === false
              : (subscription?.cancel_at_period_end ?? false)
          }
          justPaid={billing === "success"}
          canManageStripeBilling={canManageStripeBilling}
        />
      </Card>

      <Card title="Guests pack">
        {guestPackLoad.fault ? (
          <p role="status" className="mb-2 text-sm text-oxblood">
            {guestPackLoad.fault}
          </p>
        ) : null}
        <GuestPackPanel pack={guestPackLoad.pack} />
      </Card>

      <div id="calendar-feed">
        <Card title="Subscribe in your calendar">
          <CalendarFeedPanel token={calendarFeedToken} />
        </Card>
      </div>

      <Card title="Hub display">
        <HubDisplayLink />
      </Card>

      <OfflineCacheStatus />

      <Card title="Parent / child view">
        <ViewModeToggle />
      </Card>

      <Card
        title="People"
        action={
          <span className="tnum text-xs text-ink-faint">
            {members.length} {members.length === 1 ? "person" : "people"}
          </span>
        }
      >
        <PeoplePanel
          members={members}
          invites={invites}
          inviteLinks={inviteLinks}
          currentUserId={user.id}
        />
        <p className="mt-4 border-t border-rule pt-3 text-xs text-ink-faint">
          This is who can sign in. Children, birthdays and schools live on the{" "}
          <Link href="/family" className="text-action text-xs">
            Family page
          </Link>
          .
        </p>
      </Card>

      <Card title="Sign out">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-ink-soft">
            You will need your email address to get back in.
          </p>
          <div className="shrink-0">
            <SignOutButton />
          </div>
        </div>
      </Card>

      <Card title="Account" className="border-oxblood/40">
        <DeleteAccountPanel
          preview={deletionPreview.households}
          canExport={entitlements.canExport}
          billingConfigured={billingConfigured}
          requiresPasswordStepUp={requiresPasswordStepUp(user.identities)}
        />
      </Card>

      <p className="px-1 text-center text-xs text-ink-faint">
        <Link href="/privacy" className="text-action text-xs">
          Privacy policy
        </Link>
        <span className="mx-2">·</span>
        <Link href="/terms" className="text-action text-xs">
          Terms
        </Link>
      </p>
    </div>
  );
}
