# One-month free trial — launch checklist

First month free ships on **both** surfaces:

- **Web (Stripe)** — the server offers one calendar month free on both intervals
  via `trial_end`, but only to a household's *first-ever* subscription across
  Stripe **and** the App Store. A household that has subscribed anywhere before —
  even a cancelled or expired Stripe subscription, or any previous App Store
  subscription — is offered no trial. The web never promises a blanket trial.
- **iPhone (App Store)** — the one-month free-trial introductory offer is
  configured in App Store Connect for **both** products, United Kingdom
  storefront, as of **17 Dec 2026** (replacing the earlier 7-day yearly-only
  offer). The custom iOS paywall (`PaywallView`) drives eligibility and duration
  from StoreKit's `SubscriptionInfo.IntroductoryOffer` for the active product,
  so it shows "first month free" only to an Apple Account StoreKit deems
  eligible — the server does not decide, promise, or describe a native trial.

## Current state (17 Dec 2026)

- App Store Connect has a **Free trial · 1 month** introductory offer on **both**
  `co.rodor.homeapp.household.monthly` and `co.rodor.homeapp.household.yearly`,
  United Kingdom storefront, at the existing GBP price points (£7.99/month,
  £69/year). There is one introductory offer per product; the old 7-day yearly
  offer was replaced, not kept alongside it.
- The native paywall is the app's own `PaywallView`. Any "first month free"
  wording comes from `SubscriptionInfo.IntroductoryOffer` (eligibility and
  duration) for the active product; when StoreKit offers no intro to an
  account, the paywall shows the price with no trial wording.

## Apple's eligibility rule (not ours)

Apple grants **one introductory offer per customer per subscription group**.
Eligibility is decided by StoreKit at purchase time and rendered by
`PaywallView` from `SubscriptionInfo.IntroductoryOffer`. Consequences:

- An account that already redeemed the old 7-day yearly trial will not see the
  one-month trial on either product. Do not promise them one.
- The web is the reverse: the server decides eligibility (first subscription
  ever, across Stripe and the App Store, on both intervals). The two surfaces
  intentionally differ — Apple's native storefront drives its own.

## Sandbox tests

Use a **new sandbox Apple ID** for each eligibility pass (a tester who already
redeemed an intro offer stays ineligible until their sandbox purchase history is
reset in StoreKit ▸ Sandbox ▸ Account).

- [ ] Monthly: first-time sandbox purchase shows **Free for 1 month, then
      £7.99/month**, and the entitlement flips the household to paid at once.
- [ ] Yearly: first-time sandbox purchase shows **Free for 1 month, then
      £69/year**.
- [ ] A sandbox account that already took the (old 7-day or new 1-month) offer
      is offered the price with **no** trial — no "first month free" text.
- [ ] Renewal fires after the free month; cancel via Settings ▸ Apple Account
      stops it, and Restore purchases re-activates on a second install.
- [ ] `POST /api/appstore/transactions` verifies the sandbox transaction, the
      row's `expires_at` lands one month out (sandbox time may differ), and any
      open Stripe checkout for that household is expired.

## Account configuration (server)

- [ ] `APPSTORE_APP_APPLE_ID` is set on Vercel (arms App Store billing).
- [ ] Both subscription products are **Ready to Submit** and attached to the
      app version in App Store Connect.
- [ ] `REVIEW_DEMO_EMAIL` still opens the paywall ("See subscription options")
      and the demo account is not limited.

## Web side (already in this change, verify at deploy)

- [ ] First-ever Stripe checkout (monthly and yearly) carries
      `subscription_data.trial_end` one calendar month out; a resubscribe after
      cancel, or a household that previously subscribed through Apple, carries
      no trial.
- [ ] A stale/open checkout session is expired rather than left payable
      alongside a new one, and an open session for the other plan or an old
      offer is expired before a new checkout is opened, so a household can never
      hold two payable links at once.
- [ ] A household with an active App Store subscription (trial, grace period,
      or a cancellation still in term) is refused web checkout with a conflict —
      it cannot open or reuse a Stripe session and pay twice. A failed App
      Store read also refuses checkout rather than opening one blind.

## Risks

- Group-wide eligibility means some existing users get no trial on either
  product; support copy must not over-promise.
- The permanent free tier (one person, five renewals) is unchanged and separate
  from this trial — no one is auto-enrolled into the paid plan.

### Residual native risks (accepted, to watch)

- The web gate stops a household that already pays Apple from starting a new
  Stripe checkout, and an Apple activation now expires any open Stripe checkout
  for that household. What is still not enforced is the reverse at the payment
  level: `POST /api/appstore/transactions` does not refuse a purchase when
  Stripe is already paying for the household, so an owner could still pay on
  both surfaces by subscribing on each separately.
- The Apple check reads `app_store_subscriptions` at request time. A purchase
  confirmed on-device that has not yet been posted to
  `/api/appstore/transactions` (or a notification not yet written) is invisible
  to the gate, so the web gate is "as early as possible", not a transaction-level
  lock. Fully closing that race needs a DB constraint across the two providers.

## Decisions to record before going live

- Apple's one offer per group cannot be reset for users who already used the
  7-day yearly trial. Accepting that is a product decision; the code already
  matches Apple's own behaviour on the web (first subscription only).
