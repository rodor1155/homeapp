/* Copy for an App Store introductory offer, built only from StoreKit metadata.

   The iPhone app's paywall is native: StoreKit shows Apple's own sheet with the
   real offer for that Apple Account, so the server never invents one. This
   module is the shared contract the iOS `HearthStore` plugin surfaces so any
   Hearth text stays in step with what Apple actually offers. The rule that
   matters: we may say "first month free" only when StoreKit literally offers
   one free month — the UK yearly product's offer today is one week, which is
   not a free month and must not be described as one. */

export type NativeIntroPeriodUnit = "day" | "week" | "month" | "year";

export type NativeIntroOffer = {
  /** StoreKit's payment mode for the introductory offer. */
  paymentMode: "freeTrial" | "payAsYouGo" | "payUpFront";
  /** The unit of the offer's period (StoreKit SubscriptionPeriod.Unit). */
  periodUnit: NativeIntroPeriodUnit;
  /** The number of units in the offer's period (e.g. 1 for "1 month"). */
  periodValue: number;
  /** How many periods the offer lasts (StoreKit numberOfPeriods). */
  numberOfPeriods: number;
};

/**
 * True only when StoreKit literally offers one free month — the single case in
 * which the app may say "first month free".
 */
export function isFirstMonthFreeTrial(
  offer: NativeIntroOffer | null | undefined
): boolean {
  return Boolean(
    offer &&
      offer.paymentMode === "freeTrial" &&
      offer.periodUnit === "month" &&
      offer.periodValue === 1 &&
      offer.numberOfPeriods === 1
  );
}

/** Plain-English copy for an introductory offer, or null when there is none.
   Never promises more than the metadata says. */
export function nativeIntroOfferCopy(
  offer: NativeIntroOffer | null | undefined
): string | null {
  if (!offer || offer.numberOfPeriods < 1) return null;
  const total = offer.periodValue * offer.numberOfPeriods;
  const unit =
    total === 1 ? offer.periodUnit : `${offer.periodUnit}s`;
  const span = `${total} ${unit}`;
  switch (offer.paymentMode) {
    case "freeTrial":
      return `Free for ${span}`;
    case "payAsYouGo":
      return `Discounted for ${span}`;
    case "payUpFront":
      return `Pay up front for ${span}`;
  }
}
