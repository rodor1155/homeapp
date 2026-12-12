import type { BeforeSendEvent } from "@vercel/analytics";

/** Public routes whose single path segment is a secret bearer token. */
const SECRET_TOKEN_PATH = /^\/(kid|join)\/[^/?#]+/;

const REDACTED_TOKEN_PATH = /^\/(kid|join)\/\[token\](?:\/|$)/;

export function redactSecretTokenPathname(pathname: string): string {
  return pathname.replace(/^\/(kid|join)\/[^/?#]+/, "/$1/[token]");
}

/**
 * Strip secret bearer tokens from `/kid/[token]` and `/join/[token]` URLs
 * before they reach Vercel Web Analytics.
 */
export function redactSecretTokenPathsInUrl(url: string): string {
  if (!url) return url;

  if (url.startsWith("/")) {
    const hashIndex = url.indexOf("#");
    const hash = hashIndex >= 0 ? url.slice(hashIndex) : "";
    const withoutHash = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
    const queryIndex = withoutHash.indexOf("?");
    const search =
      queryIndex >= 0 ? withoutHash.slice(queryIndex) : "";
    const pathname =
      queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
    return redactSecretTokenPathname(pathname) + search + hash;
  }

  try {
    const parsed = new URL(url);
    parsed.pathname = redactSecretTokenPathname(parsed.pathname);
    return parsed.toString();
  } catch {
    return url.replace(
      /\/(kid|join)\/[^/?#]+/g,
      "/$1/[token]",
    );
  }
}

/** True when the URL still exposes a raw token segment after redaction. */
export function urlStillExposesSecretToken(url: string): boolean {
  let pathname = url;
  if (url.startsWith("http://") || url.startsWith("https://")) {
    try {
      pathname = new URL(url).pathname;
    } catch {
      return /\/(kid|join)\/[^/?#\[]+/.test(url);
    }
  } else if (url.startsWith("/")) {
    const queryIndex = url.indexOf("?");
    pathname = queryIndex >= 0 ? url.slice(0, queryIndex) : url;
    const hashIndex = pathname.indexOf("#");
    if (hashIndex >= 0) pathname = pathname.slice(0, hashIndex);
  }

  if (REDACTED_TOKEN_PATH.test(pathname)) return false;
  return SECRET_TOKEN_PATH.test(pathname);
}

export function hearthAnalyticsBeforeSend(
  event: BeforeSendEvent,
): BeforeSendEvent | null {
  const redactedUrl = redactSecretTokenPathsInUrl(event.url);

  if (urlStillExposesSecretToken(redactedUrl)) {
    return null;
  }

  if (redactedUrl === event.url) {
    return event;
  }

  return { ...event, url: redactedUrl };
}