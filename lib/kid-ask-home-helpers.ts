export const KID_ASK_RATE_LIMIT_MESSAGE =
  "You’ve sent a few asks already this hour. Wait a bit, then try again.";

/** @visibleForTesting */
export function clientIpFromHeaders(headerList: Headers): string {
  const forwarded = headerList.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headerList.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

/** @visibleForTesting */
export function friendlyKidRpcError(message: string): string {
  if (message.includes("Invalid link")) {
    return "This link isn’t working. Ask a grown-up to share a fresh one.";
  }
  if (message.includes("Rate limit reached")) {
    return KID_ASK_RATE_LIMIT_MESSAGE;
  }
  if (message.includes("Asks are paused")) {
    return "Asks are paused on this link. Ask a grown-up to turn them back on.";
  }
  if (message.includes("too long")) {
    return message;
  }
  if (message.includes("back-by") || message.includes("amount")) {
    return message;
  }
  return "We couldn’t send that just now. Try again in a moment.";
}