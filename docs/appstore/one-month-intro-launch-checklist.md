# One-month free trial — launch checklist (Apple)

What ships here is the **web** side: first month free on both Stripe intervals,
gated to a household's first-ever subscription, using Stripe's `trial_end`
(one calendar month, UTC month-end clamped). The **iPhone** side can only ever
offer what App Store Connect actually contains, so the one-month trial on both
Apple products is an App Store Connect change plus a native follow-up — not
something the server can force. This is the exact list to complete it.

## Current state (before this change)

- App Store Connect has a **7-day free-trial introductory offer on the yearly
  product only**.
- The native paywall is StoreKit's own sheet, so it already shows whatever
  Apple offers; the Hearth web code never hardcodes an Apple trial.

## 1. App Store Connect — replace the 7-day offer with one month on both

Reference:
<https://developer.apple.com/help/app-store-connect/manage-subscriptions/set-up-introductory-offers-for-auto-renewable-subscriptions>

1. App Store Connect ▸ **Subscriptions** ▸ open the group that contains both
   `co.rodor.homeapp.household.monthly` and `co.rodor.homeapp.household.yearly`.
2. For the **yearly** product: edit the existing 7-day introductory offer and
   change it to **Free trial · 1 month** (UK storefront). Do not leave the
   7-day offer alongside it — there is only one introductory offer per product.
3. For the **monthly** product: add an introductory offer
   **Free trial · 1 month** (UK storefront).
4. Confirm both offers apply to the **United Kingdom** storefront with the
   current GBP price points (£7.99/month, £69/year) — do not change the prices.
5. Save and mark the group **Ready to Submit** if it is not already.

The two products stay in the **same subscription group**, which is what makes
the "one offer per customer" rule below hold across both of them.

## 2. Eligibility — Apple's rule, not ours

Apple grants **one introductory offer per customer per subscription group**.
On iOS the server does not (and must not) decide eligibility; StoreKit does, at
purchase time, and the paywall shows the offer only to customers Apple deems
eligible. Consequences to accept and document:

- A customer who already redeemed the old 7-day yearly trial will **not** see
  the new one-month trial on either product. Do not promise them one.
- The web (Stripe) is the reverse: our server decides eligibility (first
  subscription ever, across Stripe *and* the App Store, on both intervals).
  The two surfaces intentionally differ — Apple's native storefront drives its
  own.

## 3. Native follow-up (required before launch)

- Eligibility on the iPhone is decided by StoreKit alone: Apple shows the
  introductory offer only to accounts it deems eligible, and the native
  paywall (StoreKit's own sheet) renders whatever Apple supplies. The server
  must not decide, promise, or describe a native trial — there is no shared
  offer-copy module to keep in step, because StoreKit *is* the source of
  truth. Any "first month free" text in the native app must be driven directly
  from `SubscriptionInfo.IntroductoryOffer` for the active product; until that
  metadata reports a one-month free trial, the app must not say "first month
  free".
- The native paywall itself needs no code change: it renders the offer Apple
  supplies.

## 4. Sandbox tests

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
- [ ] `POST /api/appstore/transactions` verifies the sandbox transaction and the
      row's `expires_at` lands one month out (sandbox time may differ).

## 5. Account configuration (server)

- [ ] `APPSTORE_APP_APPLE_ID` is set on Vercel (arms App Store billing).
- [ ] Both subscription products are **Ready to Submit** and attached to the
      app version in App Store Connect.
- [ ] `REVIEW_DEMO_EMAIL` still opens the paywall ("See subscription options")
      and the demo account is not limited.

## 6. Web side (already in this change, verify at deploy)

- [ ] First-ever Stripe checkout (monthly and yearly) carries
      `subscription_data.trial_end` one calendar month out; a resubscribe after
      cancel, or a household that previously subscribed through Apple, carries
      no trial.
- [ ] A stale/open checkout session from before this deploy is **not** reused
      (its `metadata.trial_offer` is absent, so the offer-scoped lookup skips
      it and the idempotency key differs).
- [ ] A household with an active App Store subscription (trial, grace period,
      or a cancellation still in term) is refused web checkout with a conflict —
      it cannot open or reuse a Stripe session and pay twice. A failed App
      Store read also refuses checkout rather than opening one blind.

## 7. Risks

- Leaving the 7-day yearly offer in place while adding one month means the wrong
  (shorter) offer keeps showing to new customers. Replace, don't add.
- Group-wide eligibility means some existing users get no trial on either
  product; support copy must not over-promise.
- The permanent free tier (one person, five renewals) is unchanged and separate
  from this trial — no one is auto-enrolled into the paid plan.

### Residual native risks (accepted, to watch)

- The web gate stops a household that already pays Apple from starting a new
  Stripe checkout. The reverse is not yet enforced: `POST /api/appstore/transactions`
  does not refuse a purchase when Stripe is already paying for the household, so
  an owner could still pay on both surfaces by subscribing on each separately.
- The Apple check reads `app_store_subscriptions` at request time. A purchase
  confirmed on-device that has not yet been posted to
  `/api/appstore/transactions` (or a notification not yet written) is invisible
  to the gate, so the web gate is "as early as possible", not a transaction-level
  lock. Fully closing that race needs a DB constraint across the two providers.

## Decisions to record before going live

- Apple's one offer per group cannot be reset for users who already used the
  7-day yearly trial. Accepting that is a product decision; the code already
  matches Apple's own behaviour on the web (first subscription only).
