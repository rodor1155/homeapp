import { describe, expect, it } from "vitest";

import {
  isFirstMonthFreeTrial,
  nativeIntroOfferCopy,
  type NativeIntroOffer,
} from "@/lib/native-offer";

describe("isFirstMonthFreeTrial", () => {
  it("is true only for a one-month free trial", () => {
    const month: NativeIntroOffer = {
      paymentMode: "freeTrial",
      periodUnit: "month",
      periodValue: 1,
      numberOfPeriods: 1,
    };
    expect(isFirstMonthFreeTrial(month)).toBe(true);
  });

  it("is false for the one-week free trial the UK yearly product offers today", () => {
    const week: NativeIntroOffer = {
      paymentMode: "freeTrial",
      periodUnit: "week",
      periodValue: 1,
      numberOfPeriods: 1,
    };
    expect(isFirstMonthFreeTrial(week)).toBe(false);
  });

  it("is false for discounted or multi-period offers", () => {
    expect(
      isFirstMonthFreeTrial({
        paymentMode: "payAsYouGo",
        periodUnit: "month",
        periodValue: 1,
        numberOfPeriods: 3,
      })
    ).toBe(false);
    expect(
      isFirstMonthFreeTrial({
        paymentMode: "freeTrial",
        periodUnit: "month",
        periodValue: 3,
        numberOfPeriods: 1,
      })
    ).toBe(false);
  });

  it("is false when there is no offer", () => {
    expect(isFirstMonthFreeTrial(null)).toBe(false);
    expect(isFirstMonthFreeTrial(undefined)).toBe(false);
  });
});

describe("nativeIntroOfferCopy", () => {
  it("describes a one-month free trial without inventing more", () => {
    expect(
      nativeIntroOfferCopy({
        paymentMode: "freeTrial",
        periodUnit: "month",
        periodValue: 1,
        numberOfPeriods: 1,
      })
    ).toBe("Free for 1 month");
  });

  it("describes the one-week free trial as one week", () => {
    expect(
      nativeIntroOfferCopy({
        paymentMode: "freeTrial",
        periodUnit: "week",
        periodValue: 1,
        numberOfPeriods: 1,
      })
    ).toBe("Free for 1 week");
  });

  it("returns null when there is no offer to promise", () => {
    expect(nativeIntroOfferCopy(null)).toBeNull();
    expect(
      nativeIntroOfferCopy({
        paymentMode: "freeTrial",
        periodUnit: "month",
        periodValue: 1,
        numberOfPeriods: 0,
      })
    ).toBeNull();
  });
});
