/*
 * Hearth — global major incidents: third-party fetch (server only).
 *
 * Everything here runs on Node behind the API route, never in the browser and
 * never at build time. The three providers are fixed, hard-coded HTTPS hosts on
 * public agency infrastructure. Every request fails closed:
 *  - no redirects are followed (a redirect means the host changed — stop),
 *  - a hard byte cap and a deadline bound every response,
 *  - only JSON that parses and matches the expected shape is returned,
 *  - any failure throws and is turned into a per-source health record by the
 *    caller (lib/emergency-incidents/aggregate.ts).
 */

import "server-only";

import type {
  EonetResponse,
  UkpnResponse,
  UsgsResponse,
} from "@/lib/emergency-incidents/normalise";

/** USGS "significant earthquakes, past week" feed (GeoJSON). */
const USGS_SIGNIFICANT_URL =
  "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_week.geojson";

/** NASA EONET open natural events (v3 JSON), trimmed to the recent end. */
const EONET_EVENTS_URL =
  "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=60";

/** UK Power Networks "National Energy Outage" records (keyless, CC BY 4.0). */
const UKPN_OUTAGES_URL =
  "https://ukpowernetworks.opendatasoft.com/api/explore/v2.1/catalog/datasets/ukpn-national-energy-outage/records";

const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 10_000;

class FetchFailure extends Error {}

/** Reads a response body up to a hard cap, then aborts if it runs over. */
async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const contentLength = response.headers.get("content-length");
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new FetchFailure("response is larger than the safety limit");
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (text.length > maxBytes) {
      throw new FetchFailure("response is larger than the safety limit");
    }
    return text;
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new FetchFailure("response is larger than the safety limit");
      }
      chunks.push(value);
    }
  }
  let length = 0;
  for (const chunk of chunks) length += chunk.byteLength;
  const merged = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return decoder.decode(merged);
}

/**
 * Fetches a fixed HTTPS URL and parses JSON, failing closed on anything
 * unexpected. No redirects, no non-HTTPS, no oversized bodies, a strict
 * deadline, and a required JSON shape check via `validate`.
 */
async function fetchJsonLimited<T>(
  url: string,
  validate: (value: unknown) => value is T,
  label: string,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch(url, {
        signal: controller.signal,
        redirect: "error",
        headers: { accept: "application/json" },
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new FetchFailure(`${label} timed out`);
      }
      throw new FetchFailure(`${label} could not be reached`);
    }

    if (!response.ok) {
      throw new FetchFailure(`${label} answered HTTP ${response.status}`);
    }

    const text = await readLimited(response, MAX_BYTES);

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new FetchFailure(`${label} returned malformed JSON`);
    }

    if (!validate(parsed)) {
      throw new FetchFailure(`${label} returned an unexpected shape`);
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

function isUsgsResponse(value: unknown): value is UsgsResponse {
  return (
    typeof value === "object" &&
    value != null &&
    Array.isArray((value as UsgsResponse).features)
  );
}

function isEonetResponse(value: unknown): value is EonetResponse {
  return (
    typeof value === "object" &&
    value != null &&
    Array.isArray((value as EonetResponse).events)
  );
}

function isUkpnResponse(value: unknown): value is UkpnResponse {
  return (
    typeof value === "object" &&
    value != null &&
    Array.isArray((value as UkpnResponse).results)
  );
}

export async function fetchUsgsSignificant(): Promise<UsgsResponse> {
  return fetchJsonLimited(USGS_SIGNIFICANT_URL, isUsgsResponse, "USGS");
}

export async function fetchEonetOpenEvents(): Promise<EonetResponse> {
  return fetchJsonLimited(EONET_EVENTS_URL, isEonetResponse, "NASA EONET");
}

/** The fields we ask UKPN for. `select` keeps postcodes (and geometry) out of
 *  the response entirely — this is regional licence-area data, not addresses. */
const UKPN_SELECT = [
  "fault_id",
  "licence_area",
  "status",
  "restored",
  "confirmed_off",
  "planned",
  "as_at_date",
  "outage_start_date",
  "date_of_restoration",
].join(",");

/** Same filter rules as normaliseUkpn, expressed for the server. This is a
 *  best-effort payload reduction — normaliseUkpn re-applies every rule and is
 *  the authoritative filter, so a remote mis-parse can never show a fault that
 *  is not genuinely an unplanned, in-progress, off-supply outage. */
const UKPN_WHERE =
  'status="In Progress" AND confirmed_off>0 AND planned="FALSE" AND date_of_restoration IS NULL';

export function ukpnOutagesUrl(): string {
  const params = new URLSearchParams({
    select: UKPN_SELECT,
    where: UKPN_WHERE,
    limit: "100",
  });
  // URLSearchParams encodes spaces as "+"; Opendatasoft accepts both, but we
  // normalise to "%20" to keep the exact, verified request shape.
  return `${UKPN_OUTAGES_URL}?${params.toString().replace(/\+/g, "%20")}`;
}

export async function fetchUkpnOutages(): Promise<UkpnResponse> {
  return fetchJsonLimited(ukpnOutagesUrl(), isUkpnResponse, "UK Power Networks");
}
