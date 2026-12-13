import {
  CHECKOUT_ALREADY_SUBSCRIBED,
  createStripeClient,
  checkoutCreateIdempotencyExtra,
  findCheckoutSessionsForPrice,
  findPayingStripeSubscription,
  isStripeConfigured,
  isStripeRowEntitled,
  loadSubscription,
  patchFromSubscription,
  planKeyFor,
  priceIdFor,
  returnUrl,
  saveSubscription,
  stripeIdempotencyKey,
  stripeSnapshotEventTime,
  type BillingInterval,
} from "@/lib/billing";
import { loadHouseholdContext, queryActiveMembership } from "@/lib/household";
import {
  isNativeShellRequest,
  WEB_CHECKOUT_BLOCKED_MESSAGE,
} from "@/lib/native-shell-request";
import { YEARLY_TRIAL_DAYS } from "@/lib/plan";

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
  const role = membership?.role;
  if (role === "teen") {
    return Response.json(
      { error: "Only adults can start checkout for this household." },
      { status: 403 }
    );
  }
  if (role !== "owner" && role !== "member") {
    return Response.json(
      { error: "Only adults can start checkout for this household." },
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

    const { open: reusable, latest } = await findCheckoutSessionsForPrice(
      stripe,
      customerId,
      price
    );
    if (reusable?.url) {
      return Response.json({ url: reusable.url });
    }

    // The trial is for a household's first subscription only, as it is on
    // the App Store, so cancelling and subscribing again does not repeat it.
    const trial =
      interval === "yearly" && !existing?.stripe_subscription_id
        ? { trial_period_days: YEARLY_TRIAL_DAYS }
        : {};

    const session = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        customer: customerId,
        line_items: [{ price, quantity: 1 }],
        // Both, because the row may not exist yet when the event arrives.
        client_reference_id: household.id,
        metadata: { household_id: household.id },
        subscription_data: { metadata: { household_id: household.id }, ...trial },
        success_url: returnUrl("/settings?billing=success"),
        cancel_url: returnUrl("/settings"),
        allow_promotion_codes: true,
      },
      {
        // Status + subscription id in the key so a legitimate resubscribe after
        // cancel is not deduped against an earlier attempt the same day.
        idempotencyKey: stripeIdempotencyKey(
          "checkout",
          household.id,
          checkoutCreateIdempotencyExtra(price, existing, latest?.id ?? null)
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
