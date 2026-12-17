import {
  CHECKOUT_ALREADY_SUBSCRIBED,
  CHECKOUT_APPLE_COVERED,
  createStripeClient,
  checkoutCreateIdempotencyExtra,
  findCheckoutSessionsForPrice,
  findPayingStripeSubscription,
  FIRST_MONTH_TRIAL_OFFER,
  hasAnyStripeSubscription,
  isFirstCheckoutTrialEligible,
  isStripeConfigured,
  isStripeRowEntitled,
  loadSubscription,
  NO_TRIAL_OFFER,
  patchFromSubscription,
  planKeyFor,
  priceIdFor,
  returnUrl,
  saveSubscription,
  stripeIdempotencyKey,
  stripeSnapshotEventTime,
  trialAttemptBucketSeconds,
  trialForCheckout,
  type BillingInterval,
  type TrialOffer,
} from "@/lib/billing";
import {
  hasAnyAppStoreSubscription,
  loadActiveAppStoreSubscription,
} from "@/lib/appstore/subscriptions";
import { loadHouseholdContext, queryActiveMembership } from "@/lib/household";
import {
  isNativeShellRequest,
  WEB_CHECKOUT_BLOCKED_MESSAGE,
} from "@/lib/native-shell-request";

export const runtime = "nodejs";

// The copy the client shows when billing has not been turned on yet.
const NOT_SET_UP = "Billing is not set up yet.";

function readInterval(body: unknown): BillingInterval {
  const interval = (body as { interval?: unknown } | null)?.interval;
  return interval === "yearly" ? "yearly" : "monthly";
}

export async function POST(request: Request) {
  if (isNativeShellRequest(request)) {
    return Response.json({ error: WEB_CHECKOUT_BLOCKED_MESSAGE }, { status: 403 });
  }

  const { supabase, user, household } = await loadHouseholdContext();
  if (!user) {
    return Response.json({ error: "You are not signed in." }, { status: 401 });
  }
  if (!household) {
    return Response.json(
      { error: "No household found for your account." },
      { status: 400 }
    );
  }

  const { data: membership } = await queryActiveMembership(supabase, user.id);
  if (membership?.role !== "owner") {
    return Response.json(
      { error: "Only the household owner can manage billing." },
      { status: 403 }
    );
  }

  if (!isStripeConfigured()) {
    return Response.json({ error: NOT_SET_UP }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const interval = readInterval(body);

  const price = priceIdFor(household.locale, interval);
  if (!price) {
    console.warn(
      `[billing] no price configured for ${planKeyFor(household.locale, interval)}`
    );
    return Response.json({ error: NOT_SET_UP }, { status: 503 });
  }

  try {
    const existing = await loadSubscription(household.id);

    if (isStripeRowEntitled(existing)) {
      return Response.json({ error: CHECKOUT_ALREADY_SUBSCRIBED }, { status: 409 });
    }

    // Strict household-wide App Store gate: if the household is already
    // covered by Apple — a free trial, a billing-grace period, or a
    // cancellation still inside its paid term — refuse to open *or reuse* a
    // Stripe checkout so no one can pay twice. A read error throws and fails
    // the request closed (the catch below), never opening checkout blind.
    const appleSubscription = await loadActiveAppStoreSubscription(household.id);
    if (appleSubscription) {
      return Response.json({ error: CHECKOUT_APPLE_COVERED }, { status: 409 });
    }

    const stripe = createStripeClient();
    let customerId = existing?.stripe_customer_id ?? null;

    if (!customerId) {
      const customer = await stripe.customers.create(
        {
          email: user.email ?? undefined,
          name: household.name,
          metadata: { household_id: household.id },
        },
        {
          idempotencyKey: stripeIdempotencyKey("customer", household.id),
        }
      );
      customerId = customer.id;

      // Remembered now so a second attempt reuses the customer, and so the
      // webhook can find the household from the customer id alone.
      const { error } = await saveSubscription(household.id, {
        stripe_customer_id: customerId,
      });
      if (error) {
        console.error("[billing] could not store the Stripe customer", error);
      }
    }

    const paying = await findPayingStripeSubscription(stripe, customerId);
    if (paying) {
      const { error } = await saveSubscription(
        household.id,
        {
          stripe_customer_id: customerId,
          ...patchFromSubscription(paying),
        },
        { stripeEventCreatedAt: stripeSnapshotEventTime() }
      );
      if (error) {
        console.error(
          "[billing] could not sync an active Stripe subscription",
          error
        );
      }
      return Response.json({ error: CHECKOUT_ALREADY_SUBSCRIBED }, { status: 409 });
    }

    // One calendar month free, on either interval, but only the first time a
    // household subscribes anywhere — a cancelled or expired Stripe
    // subscription, or any previous App Store subscription, keeps it
    // ineligible, exactly as on the App Store, so the offer cannot repeat.
    const everSubscribed =
      !isFirstCheckoutTrialEligible(existing) ||
      (await hasAnyStripeSubscription(stripe, customerId)) ||
      (await hasAnyAppStoreSubscription(household.id));
    const offer: TrialOffer = everSubscribed ? NO_TRIAL_OFFER : FIRST_MONTH_TRIAL_OFFER;

    // One deterministic UTC attempt bucket shared by the trial_end and the
    // create idempotency key, so a retry that lands in the same bucket replays
    // the exact same request body and key even when the Stripe list is stale.
    const attemptBucketSeconds = trialAttemptBucketSeconds();

    const { open: reusable, latest } = await findCheckoutSessionsForPrice(
      stripe,
      customerId,
      household.id,
      price,
      offer
    );
    if (reusable?.url) {
      return Response.json({ url: reusable.url });
    }

    const trial = trialForCheckout(offer, attemptBucketSeconds);

    const session = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        customer: customerId,
        line_items: [{ price, quantity: 1 }],
        // Both, because the row may not exist yet when the event arrives.
        client_reference_id: household.id,
        metadata: { household_id: household.id, trial_offer: offer },
        subscription_data: { metadata: { household_id: household.id }, ...trial },
        success_url: returnUrl("/settings?billing=success"),
        cancel_url: returnUrl("/settings"),
        allow_promotion_codes: true,
      },
      {
        // Household attempt scope (status + subscription id + latest session +
        // offer + attempt bucket), not price: a concurrent request for the
        // other plan reuses the same key, so Stripe refuses the second instead
        // of minting a second payable link, and a legitimate resubscribe after
        // cancel, a changed offer, or a later attempt is not deduped against an
        // earlier one.
        idempotencyKey: stripeIdempotencyKey(
          "checkout",
          household.id,
          checkoutCreateIdempotencyExtra(
            existing,
            latest?.id ?? null,
            offer,
            attemptBucketSeconds
          )
        ),
      }
    );

    if (!session.url) {
      return Response.json(
        { error: "Stripe did not return a checkout link." },
        { status: 502 }
      );
    }

    return Response.json({ url: session.url });
  } catch (error) {
    console.error("[billing] checkout failed", error);
    return Response.json(
      { error: "Could not start checkout. Please try again." },
      { status: 502 }
    );
  }
}
