import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isStaleStripeEvent,
  isStripeRowEntitled,
  saveSubscription,
} from "@/lib/billing";

const HOUSEHOLD = "5b0e1f0a-6c62-4b0c-9a55-0d6f0f5f7a11";
const NOW = new Date("2026-06-15T12:00:00.000Z");

let stored: Record<string, unknown> | null = null;

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: stored, error: null }),
        }),
      }),
      upsert: async (row: Record<string, unknown>) => {
        stored = { ...stored, ...row };
        return { error: null };
      },
    }),
  }),
}));

describe("Stripe entitlement reads", () => {
  it("requires a paid status and a current period end in the future", () => {
    expect(
      isStripeRowEntitled(
        { status: "active", current_period_end: "2026-07-01T00:00:00.000Z" },
        NOW
      )
    ).toBe(true);
    expect(
      isStripeRowEntitled(
        { status: "active", current_period_end: "2026-05-01T00:00:00.000Z" },
        NOW
      )
    ).toBe(false);
    expect(isStripeRowEntitled({ status: "canceled", current_period_end: null }, NOW)).toBe(
      false
    );
    expect(isStripeRowEntitled({ status: "active", current_period_end: null }, NOW)).toBe(
      true
    );
  });
});

describe("Stripe webhook ordering", () => {
  it("ignores events older than the stored last_stripe_event_at", () => {
    const last = { last_stripe_event_at: "2026-06-15T12:00:00.000Z" };
    expect(isStaleStripeEvent(last, Math.floor(NOW.getTime() / 1000) - 60)).toBe(true);
    expect(isStaleStripeEvent(last, Math.floor(NOW.getTime() / 1000) + 1)).toBe(false);
    expect(isStaleStripeEvent(null, Math.floor(NOW.getTime() / 1000) - 60)).toBe(false);
  });
});

describe("saveSubscription with stripeEventCreatedAt", () => {
  beforeEach(() => {
    stored = {
      household_id: HOUSEHOLD,
      status: "active",
      current_period_end: "2026-07-01T00:00:00.000Z",
      last_stripe_event_at: NOW.toISOString(),
    };
  });

  afterEach(() => {
    stored = null;
  });

  it("skips entitlement patches when the event is stale", async () => {
    const before = { ...stored };
    const result = await saveSubscription(
      HOUSEHOLD,
      { status: "canceled", current_period_end: "2026-01-01T00:00:00.000Z" },
      { stripeEventCreatedAt: Math.floor(NOW.getTime() / 1000) - 120 }
    );
    expect(result).toEqual({ error: null, applied: false });
    expect(stored).toEqual(before);
  });

  it("applies newer events and records last_stripe_event_at", async () => {
    const newer = Math.floor(NOW.getTime() / 1000) + 30;
    const result = await saveSubscription(
      HOUSEHOLD,
      { status: "canceled", current_period_end: "2026-01-01T00:00:00.000Z" },
      { stripeEventCreatedAt: newer }
    );
    expect(result).toEqual({ error: null, applied: true });
    expect(stored?.status).toBe("canceled");
    expect(stored?.last_stripe_event_at).toBe(new Date(newer * 1000).toISOString());
  });
});