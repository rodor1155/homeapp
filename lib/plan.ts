/* The two plans, as they are said to the household. Client-safe: what a
   household is actually allowed to do is decided in lib/billing.ts. */

/** How many renewals the free plan tracks in the iPhone app. */
export const FREE_RENEWAL_LIMIT = 5;

export const FREE_PLAN_COPY = `The free plan is for one person: up to ${FREE_RENEWAL_LIMIT} renewals, scanning included.`;

/** What Hearth Household adds. The iPhone app's paywall says the same. */
export const PAID_PLAN_COPY =
  "Share with your household, unlimited renewals, private document vault";

/**
 * `date` shifted a whole number of months, in UTC, with the day clamped to the
 * target month's last day (31 January + 1 month = 28/29 February). Deterministic:
 * no local time zone, no daylight saving, so the same instant always lands on the
 * same day.
 */
export function addUtcMonths(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(date.getUTCDate(), lastDay);
  return new Date(
    Date.UTC(
      year,
      month,
      day,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds()
    )
  );
}

/** The unix timestamp one calendar month from `now`, for Stripe's `trial_end`. */
export function firstMonthTrialEndSeconds(now: Date = new Date()): number {
  return Math.floor(addUtcMonths(now, 1).getTime() / 1000);
}
