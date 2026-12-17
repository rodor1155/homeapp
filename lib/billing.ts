import "server-only";

import Stripe from "stripe";
import { isAppStoreConfigured } from "@/lib/appstore/config";
import { accessEndsAt } from "@/lib/appstore/entitlement";
import { loadActiveAppStoreSubscription } from "@/lib/appstore/subscriptions";
import type { Locale } from "@/lib/household";
import { firstMonthTrialEndSeconds, FREE_RENEWAL_LIMIT } from "@/lib/plan";
import { isReviewDemoEmail } from "@/lib/review-demo";
import { createAdminClient } from "@/lib/supabase-admin";

/* What a household is allowed to do, and the Stripe plumbing behind it.
   Billing is optional: with neither Stripe (web) nor the App Store (iPhone
   app) configured, nothing here reaches either and every household gets the
   unlimited entitlements, so the gates are inert until someone actually turns
   billing on. A household is paid when either provider says so.

   `subscriptions` rows are written by the service role only, so every write in
   here goes through the admin client. Reads take a household id the caller has
   already resolved for the signed-in user. */

export type Plan = "free" | "paid";
export type BillingInterval = "monthly" | "yearly";

/** The price a household is on, e.g. 'gbp_monthly'. Stored in `plan`. */
export type PlanKey = `${"gbp" | "usd"}_${BillingInterval}`;

/** Where a household's plan comes from. */
export type EntitlementSource =
  | "unconfigured"
  | "stripe"
  | "app_store"
  | "review_demo"
  | "none";

/** What an action answers with when the household needs the paid plan. */
export const UPGRADE_MESSAGE = {
  invite:
    "Sharing your household is part of Hearth Household. The free plan is for one person.",
  familyDates: "Adding family dates is part of Hearth Household.",
} as const;

export type Entitlements = {
  plan: Plan;
  canExport: boolean;
  /** Invite someone else into the household. The free plan is for one person. */
  canInvite: boolean;
  canAddFamilyDates: boolean;
  /** The document vault in the iPhone app. */
  hasDocumentVault: boolean;
  /** Renewals the iPhone app will track; null is unlimited. */
  renewalLimit: number | null;
  activeSubscription: boolean;
  source: EntitlementSource;
  /** When the App Store subscription's access ends, when that is the source. */
  appStoreAccessEndsAt: string | null;
  appStoreAutoRenew: boolean | null;
};

export type SubscriptionRow = {
  household_id: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  status: string;
  plan: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  /** Stripe Event.created (seconds) for the last applied subscription webhook. */
  last_stripe_event_at: string | null;
};

export const SUBSCRIPTION_SELECT =
  "household_id, stripe_customer_id, stripe_subscription_id, status, plan, current_period_end, cancel_at_period_end, last_stripe_event_at";

/** Stripe statuses that count as paid. Everything else is treated as free. */
const PAID_STATUSES = ["active", "trialing"];

function paid(
  source: EntitlementSource,
  appStore: { endsAt: string | null; autoRenew: boolean | null } = {
    endsAt: null,
    autoRenew: null,
  }
): Entitlements {
  return {
    plan: "paid",
    canExport: true,
    canInvite: true,
    canAddFamilyDates: true,
    hasDocumentVault: true,
    renewalLimit: null,
    // "Active subscription" means a real one: an unconfigured deployment and
    // the App Review demo account are paid without anything being billed.
    activeSubscription: source === "stripe" || source === "app_store",
    source,
    appStoreAccessEndsAt: appStore.endsAt,
    appStoreAutoRenew: appStore.autoRenew,
  };
}

const FREE: Entitlements = {
  plan: "free",
  canExport: false,
  canInvite: false,
  canAddFamilyDates: false,
  hasDocumentVault: false,
  renewalLimit: FREE_RENEWAL_LIMIT,
  activeSubscription: false,
  source: "none",
  appStoreAccessEndsAt: null,
  appStoreAutoRenew: null,
};

const PRICE_ENV: Record<PlanKey, string> = {
  gbp_monthly: "STRIPE_PRICE_GBP_MONTHLY",
  gbp_yearly: "STRIPE_PRICE_GBP_YEARLY",
  usd_monthly: "STRIPE_PRICE_USD_MONTHLY",
  usd_yearly: "STRIPE_PRICE_USD_YEARLY",
};

/** True only when there is a Stripe key to talk to. */
export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

/**
 * True when either way of paying is switched on: Stripe on the web, or
 * App Store subscriptions in the iPhone app. This is what arms the gates.
 */
export function isBillingConfigured(): boolean {
  return isStripeConfigured() || isAppStoreConfigured();
}

/** Callers must check isStripeConfigured() first; this throws if they didn't. */
export function createStripeClient(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new Error(
      "Missing STRIPE_SECRET_KEY — Stripe is not set up. Guard with isStripeConfigured() before calling createStripeClient()."
    );
  }
  return new Stripe(key);
}

/** Absolute URL for Stripe to send the customer back to. */
export function returnUrl(path: string): string {
  const base = (
    process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"
  ).replace(/\/+$/, "");
  return `${base}${path}`;
}

export function planKeyFor(
  locale: Locale | null,
  interval: BillingInterval
): PlanKey {
  return `${locale === "US" ? "usd" : "gbp"}_${interval}`;
}

/** The configured Stripe price for a household's currency, or null if unset. */
export function priceIdFor(
  locale: Locale | null,
  interval: BillingInterval
): string | null {
  return process.env[PRICE_ENV[planKeyFor(locale, interval)]]?.trim() || null;
}

/** Which of our four prices a Stripe price id is, for recording `plan`. */
export function planForPriceId(priceId: string | null): PlanKey | null {
  if (!priceId) return null;
  for (const key of Object.keys(PRICE_ENV) as PlanKey[]) {
    if (process.env[PRICE_ENV[key]]?.trim() === priceId) return key;
  }
  return null;
}

export function isPaidStatus(status: string | null | undefined): boolean {
  return Boolean(status && PAID_STATUSES.includes(status));
}

function stripePeriodEndMs(row: Pick<SubscriptionRow, "current_period_end">): number | null {
  if (!row.current_period_end) return null;
  const ms = Date.parse(row.current_period_end);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Whether the stored Stripe row grants access right now. Status alone is not
 * enough: a stale webhook can leave active with a period end in the past.
 */
export function isStripeRowEntitled(
  row: Pick<SubscriptionRow, "status" | "current_period_end"> | null | undefined,
  now: Date = new Date()
): boolean {
  if (!row || !isPaidStatus(row.status)) return false;
  const end = stripePeriodEndMs(row);
  return end === null || end > now.getTime();
}

/** True when a webhook event is older than what the row already reflects. */
export function isStaleStripeEvent(
  existing: Pick<SubscriptionRow, "last_stripe_event_at"> | null,
  eventCreatedAtSeconds: number
): boolean {
  if (!existing?.last_stripe_event_at || eventCreatedAtSeconds <= 0) return false;
  const lastMs = Date.parse(existing.last_stripe_event_at);
  if (Number.isNaN(lastMs)) return false;
  return eventCreatedAtSeconds * 1000 < lastMs;
}

/** Shown when checkout would create a second paying Stripe subscription. */
export const CHECKOUT_ALREADY_SUBSCRIBED =
  "This household already has an active subscription. Use Manage billing below to change your plan or payment method.";

/** Shown when the household is already covered by an App Store subscription. */
export const CHECKOUT_APPLE_COVERED =
  "This household is already subscribed through the App Store. Manage or cancel it in your Apple Account subscriptions — you do not need to pay twice.";

/** Which offer a checkout session carries. Recorded on the session's metadata so
   a stale session minted under a previous offer is never reused. */
export type TrialOffer = "first_month_free" | "none";

export const FIRST_MONTH_TRIAL_OFFER: TrialOffer = "first_month_free";
export const NO_TRIAL_OFFER: TrialOffer = "none";

/**
 * True when a household has never had a Stripe subscription, so its next
 * checkout is the first — and the only one that may start with a free month.
 * The stored subscription id is definitive: it is set on the first subscription
 * webhook and never cleared, so a resubscribe or an expired subscription keeps
 * the household ineligible.
 */
export function isFirstCheckoutTrialEligible(
  existing: Pick<SubscriptionRow, "stripe_subscription_id"> | null | undefined
): boolean {
  return !existing?.stripe_subscription_id;
}

/** Any subscription at all on the customer — `status: "all"` so a cancelled,
   ended or expired subscription also counts, and a resubscriber whose row lost
   its reference is not promised a second free month. */
export async function hasAnyStripeSubscription(
  stripe: Stripe,
  customerId: string
): Promise<boolean> {
  const page = await stripe.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 1,
  });
  return page.data.length > 0;
}

/** How finely a checkout attempt is bucketed in UTC so a retry that lands in the
   same bucket replays the exact same trial_end and idempotency key. One minute. */
export const TRIAL_ATTEMPT_BUCKET_SECONDS = 60;

/** The unix second at the start of `now`'s attempt bucket — a whole UTC minute. */
export function trialAttemptBucketSeconds(now: Date = new Date()): number {
  const seconds = Math.floor(now.getTime() / 1000);
  return seconds - (seconds % TRIAL_ATTEMPT_BUCKET_SECONDS);
}

/**
 * The `subscription_data` trial fields for a checkout session under `offer`.
 * `trial_end` is derived from the same deterministic attempt bucket that goes
 * into the create idempotency key, so a retry that reuses the key also replays
 * the same `trial_end` — never a wall-clock read a few seconds later.
 */
export function trialForCheckout(
  offer: TrialOffer,
  attemptBucketSeconds: number = trialAttemptBucketSeconds()
): { trial_end: number } | Record<string, never> {
  return offer === FIRST_MONTH_TRIAL_OFFER
    ? {
        trial_end: firstMonthTrialEndSeconds(
          new Date(attemptBucketSeconds * 1000)
        ),
      }
    : {};
}

/**
 * A paying subscription on the customer in Stripe. Listed separately because
 * Stripe's list filter accepts one status at a time.
 */
export async function findPayingStripeSubscription(
  stripe: Stripe,
  customerId: string
): Promise<Stripe.Subscription | null> {
  for (const status of PAID_STATUSES) {
    const page = await stripe.subscriptions.list({
      customer: customerId,
      status: status as Stripe.SubscriptionListParams.Status,
      limit: 1,
    });
    if (page.data[0]) return page.data[0];
  }
  return null;
}

export type CheckoutSessionsForPrice = {
  /** An open session for this price — safe to send the customer back to. */
  open: Stripe.Checkout.Session | null;
  /** Newest Hearth subscription checkout (any status), for idempotency scoping. */
  latest: Stripe.Checkout.Session | null;
};

function sessionMatchesSubscriptionPrice(
  session: Stripe.Checkout.Session,
  priceId: string,
  offer: TrialOffer
): boolean {
  if (session.mode !== "subscription") return false;
  // Only reuse a session minted under the same offer. Sessions created before
  // offers were recorded carry no `trial_offer` metadata and never match, so a
  // stale 7-day-trial session is not handed back under the new offer.
  if (session.metadata?.trial_offer !== offer) return false;
  const items = session.line_items?.data ?? [];
  return items.some((item) => item.price?.id === priceId);
}

/** Whether a checkout session is one of our subscription checkouts for the
   household. Both client_reference_id and metadata.household_id are set on
   create; matching either covers sessions minted before one of them existed. */
function isHearthSubscriptionSession(
  session: Stripe.Checkout.Session,
  householdId: string
): boolean {
  return (
    session.mode === "subscription" &&
    (session.client_reference_id === householdId ||
      session.metadata?.household_id === householdId)
  );
}

/** Every checkout session for the customer, following Stripe's pages. */
async function listAllCheckoutSessions(
  stripe: Stripe,
  customerId: string
): Promise<Stripe.Checkout.Session[]> {
  const sessions: Stripe.Checkout.Session[] = [];
  let startingAfter: string | undefined;
  for (;;) {
    const params: Stripe.Checkout.SessionListParams = {
      customer: customerId,
      limit: 100,
      expand: ["data.line_items"],
    };
    if (startingAfter) params.starting_after = startingAfter;
    const page = await stripe.checkout.sessions.list(params);
    sessions.push(...page.data);
    if (!page.has_more) break;
    const last = page.data[page.data.length - 1];
    if (!last?.id) break;
    startingAfter = last.id;
  }
  return sessions;
}

/** Expires one checkout session. Throws so a caller that cannot afford to leave
   a second payable link open can fail closed instead of minting one. */
async function expireCheckoutSession(
  stripe: Stripe,
  sessionId: string
): Promise<void> {
  await stripe.checkout.sessions.expire(sessionId);
}

/**
 * Lists every checkout session for the household once and expires anything open
 * that is not the session we are about to hand back: a different plan, an old
 * or absent offer, or a duplicate. That leaves at most one payable link, so a
 * customer who started on yearly and switched to monthly (or vice versa) cannot
 * complete both. Expiring fails closed: if a session expired or completed under
 * us, the error propagates so the caller refuses rather than creating a second.
 */
export async function findCheckoutSessionsForPrice(
  stripe: Stripe,
  customerId: string,
  householdId: string,
  priceId: string,
  offer: TrialOffer = NO_TRIAL_OFFER
): Promise<CheckoutSessionsForPrice> {
  const sessions = await listAllCheckoutSessions(stripe, customerId);
  const hearth = sessions.filter((session) =>
    isHearthSubscriptionSession(session, householdId)
  );

  // Stripe lists newest first, so the head of the list scopes the next
  // idempotency key even when nothing is open.
  const latest = hearth[0] ?? null;

  const open = hearth.filter((session) => session.status === "open");
  const matching = open.filter((session) =>
    sessionMatchesSubscriptionPrice(session, priceId, offer)
  );
  // Reuse the newest matching open session with a link; expire every other open
  // session — incompatible or duplicate — so only one payable link survives.
  const reusable = matching.find((session) => session.url) ?? null;

  for (const session of open) {
    if (session.id === reusable?.id) continue;
    await expireCheckoutSession(stripe, session.id);
  }

  return { open: reusable, latest };
}

/** Reuse an in-progress Checkout for the same price so double-taps share one
   session, expiring incompatible open sessions first. */
export async function findOpenCheckoutSessionForPrice(
  stripe: Stripe,
  customerId: string,
  householdId: string,
  priceId: string
): Promise<Stripe.Checkout.Session | null> {
  const { open } = await findCheckoutSessionsForPrice(
    stripe,
    customerId,
    householdId,
    priceId
  );
  return open;
}

/**
 * Best effort: once a household becomes entitled through the App Store, expire
 * any open Stripe checkout so no one can also pay on the web. Called after the
 * verified entitlement is recorded; it never throws, so a Stripe cleanup
 * failure cannot block a purchase or restore.
 */
export async function expireOpenCheckoutSessionsForHousehold(
  householdId: string
): Promise<void> {
  if (!isStripeConfigured()) return;
  try {
    const subscription = await loadSubscription(householdId);
    const customerId = subscription?.stripe_customer_id;
    if (!customerId) return;
    const stripe = createStripeClient();
    const sessions = await listAllCheckoutSessions(stripe, customerId);
    const open = sessions.filter(
      (session) =>
        isHearthSubscriptionSession(session, householdId) &&
        session.status === "open"
    );
    for (const session of open) {
      await expireCheckoutSession(stripe, session.id);
    }
  } catch (error) {
    console.warn(
      "[billing] could not expire Stripe checkout sessions after App Store activation",
      error instanceof Error ? error.message : error
    );
  }
}

/** Stripe idempotency `extra` segment for checkout.session.create. The scope is
   the household's attempt — not the price — so a concurrent request for the
   other plan reuses the same key and Stripe refuses the conflicting second
   request instead of minting a second payable link. The offer and the attempt
   bucket are in the key so a changed offer or a later attempt is never replayed
   as an earlier one. */
export function checkoutCreateIdempotencyExtra(
  existing: Pick<
    SubscriptionRow,
    "status" | "stripe_subscription_id"
  > | null,
  latestCheckoutSessionId: string | null,
  offer: TrialOffer = NO_TRIAL_OFFER,
  attemptBucketSeconds: number = trialAttemptBucketSeconds()
): string {
  return `${existing?.status ?? "none"}-${existing?.stripe_subscription_id ?? "none"}-${latestCheckoutSessionId ?? "none"}-${offer}-${attemptBucketSeconds}`;
}

export function stripeIdempotencyKey(kind: string, householdId: string, extra = ""): string {
  const base = `hearth-${kind}-${householdId}${extra ? `-${extra}` : ""}`;
  return base.length <= 255 ? base : base.slice(0, 255);
}

export async function loadSubscription(
  householdId: string
): Promise<SubscriptionRow | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("subscriptions")
    .select(SUBSCRIPTION_SELECT)
    .eq("household_id", householdId)
    .maybeSingle();

  if (error) {
    console.warn("[billing] could not read the subscription", error.message);
    return null;
  }
  return (data as SubscriptionRow | null) ?? null;
}

/**
 * What this household may do. With billing unconfigured everyone is on the
 * paid set, so adding a gate never takes something away from existing users.
 * Once it is configured, a household is paid only off a status Stripe told us
 * about or a subscription the App Store signed for.
 *
 * `userEmail` is the signed-in user's: the App Review demo account
 * (REVIEW_DEMO_EMAIL) is let past the paywall here, on the server, and
 * nowhere else.
 */
export async function getEntitlements(
  householdId: string,
  options: { userEmail?: string | null } = {}
): Promise<Entitlements> {
  if (isReviewDemoEmail(options.userEmail)) return paid("review_demo");
  if (!isBillingConfigured()) return paid("unconfigured");

  if (isStripeConfigured()) {
    const subscription = await loadSubscription(householdId);
    if (isStripeRowEntitled(subscription)) return paid("stripe");
  }

  let appStore: Awaited<ReturnType<typeof loadActiveAppStoreSubscription>> = null;
  try {
    appStore = await loadActiveAppStoreSubscription(householdId);
  } catch (error) {
    // Fail closed: without a confirmed App Store subscription the household
    // is not paid, so a read error must never grant paid access.
    console.warn(
      "[billing] could not read the App Store subscription",
      error instanceof Error ? error.message : error
    );
    appStore = null;
  }
  if (appStore) {
    const endsAt = accessEndsAt(appStore);
    return paid("app_store", {
      endsAt: endsAt === null ? null : new Date(endsAt).toISOString(),
      autoRenew: appStore.auto_renew,
    });
  }

  return { ...FREE };
}

export type SubscriptionPatch = Partial<Omit<SubscriptionRow, "household_id">>;

const ENTITLEMENT_PATCH_KEYS: (keyof SubscriptionPatch)[] = [
  "stripe_subscription_id",
  "status",
  "plan",
  "current_period_end",
  "cancel_at_period_end",
];

function patchTouchesEntitlement(patch: SubscriptionPatch): boolean {
  return ENTITLEMENT_PATCH_KEYS.some((key) => patch[key] !== undefined);
}

export type SaveSubscriptionResult = {
  error: string | null;
  /** False when a dated Stripe event was older than what is already stored. */
  applied: boolean;
};

/**
 * Writes what Stripe told us, creating the household's row if it has none.
 *
 * Pass `stripeEventCreatedAt` (Event.created, unix seconds) for subscription
 * webhooks and live API snapshots so out-of-order delivery cannot clobber
 * newer state. Customer-only writes omit it.
 */
export async function saveSubscription(
  householdId: string,
  patch: SubscriptionPatch,
  options: { stripeEventCreatedAt?: number } = {}
): Promise<SaveSubscriptionResult> {
  const { stripeEventCreatedAt } = options;
  const touchesEntitlement = patchTouchesEntitlement(patch);

  if (touchesEntitlement && stripeEventCreatedAt !== undefined) {
    const existing = await loadSubscription(householdId);
    if (isStaleStripeEvent(existing, stripeEventCreatedAt)) {
      return { error: null, applied: false };
    }
  }

  const row: Record<string, unknown> = {
    household_id: householdId,
    ...patch,
    updated_at: new Date().toISOString(),
  };

  if (touchesEntitlement && stripeEventCreatedAt !== undefined && stripeEventCreatedAt > 0) {
    row.last_stripe_event_at = new Date(stripeEventCreatedAt * 1000).toISOString();
  }

  const supabase = createAdminClient();
  const { error } = await supabase.from("subscriptions").upsert(row, {
    onConflict: "household_id",
  });
  return { error: error?.message ?? null, applied: true };
}

/** Unix seconds for a live subscriptions.retrieve — treated like a fresh event. */
export function stripeSnapshotEventTime(): number {
  return Math.floor(Date.now() / 1000);
}

/** The household behind a Stripe customer — how webhook events find us. */
export async function householdIdForCustomer(
  customerId: string
): Promise<string | null> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("subscriptions")
    .select("household_id")
    .eq("stripe_customer_id", customerId)
    .maybeSingle();
  return (data?.household_id as string | undefined) ?? null;
}

/**
 * When the household is next billed. Stripe keeps the period on the
 * subscription's items rather than the subscription, so take the last one to
 * end.
 */
export function periodEndFrom(subscription: Stripe.Subscription): string | null {
  let latest: number | null = null;
  for (const item of subscription.items?.data ?? []) {
    const end = item.current_period_end;
    if (typeof end === "number" && (latest === null || end > latest)) {
      latest = end;
    }
  }
  return latest === null ? null : new Date(latest * 1000).toISOString();
}

/** The patch for a subscription event: status, price, period and cancellation. */
export function patchFromSubscription(
  subscription: Stripe.Subscription
): SubscriptionPatch {
  const priceId = subscription.items?.data[0]?.price?.id ?? null;
  return {
    stripe_subscription_id: subscription.id,
    status: subscription.status,
    plan: planForPriceId(priceId),
    current_period_end: periodEndFrom(subscription),
    cancel_at_period_end: subscription.cancel_at_period_end,
  };
}
