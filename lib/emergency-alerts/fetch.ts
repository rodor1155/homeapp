/*
 * Hardened fetch for the emergency-alerts sources.
 *
 * Every upstream request the feature makes goes through `httpGet`, which
 * enforces a fixed host allowlist, a timeout, a byte cap and "no redirects"
 * before the body is ever parsed. The allowlist lives in one place so a stray
 * URL from a parsed feed can never be fetched.
 *
 * `assertAllowedUrl` is pure and unit-tested; `httpGet` accepts an injectable
 * fetch so the source parsers can be exercised offline against fixtures.
 */

export type HttpResult =
  | { ok: true; status: number; body: string }
  | { ok: false; status: number | null; error: string };

export type FetchFn = typeof fetch;

const ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "www.metoffice.gov.uk",
  "environment.data.gov.uk",
  "www.gov.uk",
  "customer-api.open-meteo.com",
  "data.elexon.co.uk",
]);

export const DEFAULT_TIMEOUT_MS = 8_000;
export const DEFAULT_MAX_BYTES = 512 * 1024;

/** Rejects any URL whose host is not on the fixed allowlist. */
export function assertAllowedUrl(rawUrl: string): void {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("invalid-url");
  }
  if (url.protocol !== "https:") throw new Error("non-https-url");
  if (!ALLOWED_HOSTS.has(url.hostname)) throw new Error("host-not-allowed");
}

export type HttpGetOptions = {
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
  fetchImpl?: FetchFn;
};

export async function httpGet(
  rawUrl: string,
  options: HttpGetOptions = {},
): Promise<HttpResult> {
  assertAllowedUrl(rawUrl);

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response: Response;
    try {
      response = await fetchImpl(rawUrl, {
        method: "GET",
        signal: controller.signal,
        // Never follow a redirect: the response must come from the exact host
        // we asked for, not wherever a 3xx points.
        redirect: "error",
        headers: {
          "User-Agent": "HearthHome/1.0 (family home app; emergency readiness)",
          Accept: "application/xml, application/atom+xml, application/json, text/xml;q=0.9, */*;q=0.5",
          ...options.headers,
        },
      });
    } catch (error) {
      const aborted = (error as Error)?.name === "AbortError";
      return {
        ok: false,
        status: null,
        error: aborted ? "timeout" : "fetch-failed",
      };
    }

    if (!response.ok) {
      // Drain a little so the connection is reusable, then report.
      await response.body?.cancel().catch(() => {});
      return { ok: false, status: response.status, error: "http-error" };
    }

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      return { ok: false, status: response.status, error: "too-large" };
    }
    return { ok: true, status: response.status, body: bufferToString(buffer) };
  } finally {
    clearTimeout(timer);
  }
}

function bufferToString(buffer: ArrayBuffer): string {
  // TextDecoder handles UTF-8 (and the ASCII/UTF-8 feeds we read) safely.
  return new TextDecoder("utf-8", { fatal: false }).decode(buffer);
}
