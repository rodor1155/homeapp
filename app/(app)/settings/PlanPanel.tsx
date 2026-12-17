"use client";

import { useState } from "react";
import type { BillingInterval, EntitlementSource, Plan } from "@/lib/billing";
import type { Locale } from "@/lib/household";
import { FREE_PLAN_COPY, PAID_PLAN_COPY } from "@/lib/plan";
import { Button } from "@/components/ui";
import { openExternalUrl } from "@/lib/open-external";
import { useCapacitorNativeState } from "@/lib/use-is-capacitor-native";
import NativePlanPanel from "./NativePlanPanel";

/* What each plan costs, as it is said to the household. Keep these in step
   with the Stripe prices behind STRIPE_PRICE_GBP_* / STRIPE_PRICE_USD_*. */
const PRICES: Record<Locale, Record<BillingInterval, string>> = {
  UK: { monthly: "£7.99 a month", yearly: "£69 a year" },
  US: { monthly: "$6.99 a month", yearly: "$59 a year" },
};

type Props = {
  /** Billing of either kind (Stripe or the App Store) is switched on. */
  configured: boolean;
  /** Stripe specifically — what the web checkout below needs. */
  stripeConfigured: boolean;
  plan: Plan;
  source: EntitlementSource;
  householdId: string;
  locale: Locale | null;
  /** ISO timestamp for when the current period ends, if we have been told. */
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  justPaid: boolean;
  /** Stripe portal (cancel, card, invoices) — household owner only. */
  canManageStripeBilling: boolean;
};

function formatDate(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === "US" ? "en-US" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export default function PlanPanel({
  configured,
  stripeConfigured,
  plan,
  source,
  householdId,
  locale,
  periodEnd,
  cancelAtPeriodEnd,
  justPaid,
  canManageStripeBilling,
}: Props) {
  const shell = useCapacitorNativeState();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prices = PRICES[locale ?? "UK"];

  // Until we know whether this is the iPhone app, show neither card: the web
  // checkout must never flash in the app, nor the App Store card on the web.
  if (shell === "unknown") return null;

  // In the iPhone app the plan is bought and managed through Apple only:
  // nothing below this point (web checkout, the billing portal) is rendered.
  if (shell === "native") {
    return (
      <NativePlanPanel
        configured={configured}
        plan={plan}
        source={source}
        householdId={householdId}
        locale={locale}
        periodEnd={periodEnd}
        cancelAtPeriodEnd={cancelAtPeriodEnd}
      />
    );
  }

  async function open(
    key: string,
    path: string,
    body: Record<string, string> = {}
  ) {
    setError(null);
    setPending(key);
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };

      if (response.ok && payload.url) {
        await openExternalUrl(payload.url, { sameTab: true });
        return;
      }
      setError(payload.error ?? "Something went wrong. Please try again.");
    } catch {
      setError("Could not reach Stripe. Please try again.");
    }
    setPending(null);
  }

  if (!configured) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-ink-soft">
          Everything in Hearth is switched on for this household.
        </p>
        <p className="text-xs text-ink-faint">Billing isn’t set up yet.</p>
      </div>
    );
  }

  if (plan === "paid" && source !== "stripe") {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-ink">
          You are on the full plan — household sharing, unlimited renewals
          and the private document vault.
        </p>
        {source === "app_store" ? (
          <>
            {periodEnd ? (
              <p className="tnum text-sm text-ink-soft">
                {cancelAtPeriodEnd ? "Ends on " : "Renews on "}
                {formatDate(periodEnd, locale ?? "UK")}
              </p>
            ) : null}
            <p className="text-xs text-ink-faint">
              Subscribed in the iPhone app. Manage or cancel it in your Apple
              Account subscriptions.
            </p>
          </>
        ) : null}
      </div>
    );
  }

  if (plan === "paid") {
    return (
      <div className="flex flex-col gap-4">
        <div>
          <p className="text-sm text-ink">
            You are on the full plan — household sharing, unlimited renewals
            and the private document vault.
          </p>
          {periodEnd ? (
            <p className="tnum mt-1 text-sm text-ink-soft">
              {cancelAtPeriodEnd ? "Ends on " : "Renews on "}
              {formatDate(periodEnd, locale ?? "UK")}
            </p>
          ) : null}
        </div>

        {error ? <p className="text-sm mark-fault">{error}</p> : null}

        {canManageStripeBilling ? (
          <div>
            <Button
              type="button"
              variant="quiet"
              disabled={pending !== null}
              onClick={() => open("portal", "/api/stripe/portal")}
            >
              {pending ? "Opening…" : "Manage billing"}
            </Button>
            <p className="mt-2 text-xs text-ink-faint">
              Change card, see invoices, or cancel in one click.
            </p>
          </div>
        ) : (
          <p className="text-xs text-ink-faint">
            Billing is managed by the household owner — they can change card,
            view invoices, or cancel from this page on their account.
          </p>
        )}
      </div>
    );
  }

  if (!stripeConfigured) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-ink">You are on the free plan.</p>
        <p className="text-sm text-ink-soft">{FREE_PLAN_COPY}</p>
        <p className="text-sm text-ink-soft">
          Hearth Household: {PAID_PLAN_COPY}. You can subscribe in the Hearth
          Home iPhone app.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm text-ink">
          You are on the free plan.
        </p>
        <p className="mt-1 text-sm text-ink-soft">{FREE_PLAN_COPY}</p>
        <p className="mt-1 text-sm text-ink-soft">
          Hearth Household: {PAID_PLAN_COPY}.
        </p>
      </div>

      {justPaid ? (
        <p className="text-sm mark-filed">
          Thank you — your plan is being brought up to date. Reload in a moment
          if it still says free.
        </p>
      ) : null}
      {error ? <p className="text-sm mark-fault">{error}</p> : null}

      {canManageStripeBilling ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={pending !== null}
              onClick={() =>
                open("monthly", "/api/stripe/checkout", { interval: "monthly" })
              }
            >
              {pending === "monthly" ? "Opening…" : prices.monthly}
            </Button>
            <Button
              type="button"
              variant="quiet"
              disabled={pending !== null}
              onClick={() =>
                open("yearly", "/api/stripe/checkout", { interval: "yearly" })
              }
            >
              {pending === "yearly" ? "Opening…" : prices.yearly}
            </Button>
          </div>
          <p className="text-xs text-ink-faint">
            Your first month is free the first time your household subscribes,
            on either plan. You won&apos;t be charged until a month after you
            subscribe — then the plan renews automatically at the price shown
            until you cancel. Cancel any time from this page; you keep access
            until the end of the period you&apos;ve paid for.
          </p>
        </>
      ) : (
        <p className="text-xs text-ink-faint">
          Only the household owner can start or change a web subscription on this
          household. Ask them to open Settings → Plan on their account, or
          subscribe in the Hearth Home iPhone app.
        </p>
      )}
    </div>
  );
}
