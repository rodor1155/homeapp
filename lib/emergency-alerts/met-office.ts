/*
 * Met Office severe weather warnings (RSS 2.0).
 *
 * Source: https://www.metoffice.gov.uk/public/data/PWSCache/WarningsRSS/Region/<code>
 * Codes: UK plus the 16 regions listed below (documented on the Met Office
 * "RSS feeds" guide). Crown copyright; the RSS terms require attribution and a
 * direct link to the warning page — both are carried through to the UI.
 *
 * The feed is currently empty whenever no warnings are in force, so an empty
 * channel is "clear", not an error.
 */

import type { FetchFn } from "./fetch";
import { httpGet, type HttpResult } from "./fetch";
import { extractTag, htmlToText, splitBlocks } from "./xml";
import { nowIso } from "./format";
import { SEVERITY_ORDER } from "./types";
import type { AlertItem, AlertScope, AlertSeverity, SourceResult } from "./types";

export const MET_OFFICE_RSS_BASE =
  "https://www.metoffice.gov.uk/public/data/PWSCache/WarningsRSS/Region/";

export const MET_OFFICE_UK_PAGE =
  "https://www.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings";

/** Region codes → the plain-English label shown to the household. */
export const MET_OFFICE_REGION_LABELS: Record<string, string> = {
  UK: "UK",
  os: "Orkney & Shetland",
  he: "Highlands & Eilean Siar",
  gr: "Grampian",
  st: "Strathclyde",
  ta: "Central, Tayside & Fife",
  dg: "SW Scotland, Lothian Borders",
  ni: "Northern Ireland",
  wl: "Wales",
  nw: "North West England",
  ne: "North East England",
  yh: "Yorkshire & Humber",
  wm: "West Midlands",
  em: "East Midlands",
  ee: "East of England",
  sw: "South West England",
  se: "London & South East England",
};

export function metOfficeRegionLabel(code: string): string {
  return MET_OFFICE_REGION_LABELS[code] ?? code;
}

/** Red → severe, Amber → warning, Yellow → alert, anything else → info. */
export function metOfficeSeverity(text: string): AlertSeverity {
  // Whole words only — "hundred" must never read as a red warning.
  if (/\bred\b/i.test(text)) return "severe";
  if (/\bamber\b/i.test(text)) return "warning";
  if (/\byellow\b/i.test(text)) return "alert";
  return "info";
}

type MetOfficeItem = {
  id: string;
  title: string;
  description: string;
  link: string | null;
  pubDate: string | null;
};

/**
 * Parse an RSS 2.0 document into the items we render. Pure and offline-safe.
 */
export function parseMetOfficeRss(xml: string): MetOfficeItem[] {
  return splitBlocks(xml, "item").map((block, index) => {
    const title = extractTag(block, "title") ?? "";
    const description = extractTag(block, "description") ?? "";
    const link = extractTag(block, "link");
    const guid = extractTag(block, "guid");
    const pubDate = extractTag(block, "pubDate");
    return {
      id: guid ?? link ?? `${title}-${index}`,
      title,
      description,
      link: link || null,
      pubDate: pubDate || null,
    };
  });
}

function toAlertItem(item: MetOfficeItem, scope: AlertScope): AlertItem {
  const severity = metOfficeSeverity(`${item.title} ${item.description}`);
  return {
    id: item.id,
    severity,
    headline: htmlToText(item.title),
    detail: item.description ? htmlToText(item.description) : undefined,
    area: scope === "national" ? "UK" : "",
    scope,
    issuedAt: item.pubDate ?? undefined,
    link: item.link ?? MET_OFFICE_UK_PAGE,
  };
}

export type MetOfficeResult = {
  items: AlertItem[];
  channelTitle: string | null;
};

/** A Met Office RSS body has an `<rss>`/`<channel>` root; HTML does not. */
function looksLikeRssFeed(body: string): boolean {
  return /<\s*rss(?:\s|>)/i.test(body) || /<\s*channel(?:\s|>)/i.test(body);
}

/** One copy per warning id, preferring the region-labelled copy over "UK". */
function dedupeItems(items: AlertItem[]): AlertItem[] {
  const seen = new Map<string, AlertItem>();
  for (const item of items) {
    const existing = seen.get(item.id);
    if (!existing) {
      seen.set(item.id, item);
    } else if (item.area && item.area !== "UK") {
      seen.set(item.id, item);
    }
  }
  return [...seen.values()];
}

/** Loads national + regional feeds and folds them into one source result. */
export async function loadMetOffice(
  regionCode: string,
  fetchImpl?: FetchFn,
): Promise<SourceResult> {
  const fetchedAt = nowIso();
  const regionLabel = metOfficeRegionLabel(regionCode);
  const regionRequested = regionCode !== "UK";

  const [ukResult, regionResult] = await Promise.all([
    httpGet(`${MET_OFFICE_RSS_BASE}UK`, { fetchImpl }),
    regionRequested
      ? httpGet(`${MET_OFFICE_RSS_BASE}${regionCode}`, { fetchImpl })
      : Promise.resolve(null as HttpResult | null),
  ]);

  const items: AlertItem[] = [];

  const ukOk = ukResult.ok && looksLikeRssFeed(ukResult.body);
  if (ukOk) {
    items.push(...parseMetOfficeRss(ukResult.body).map((i) => toAlertItem(i, "national")));
  }

  const regionOk =
    !regionRequested ||
    (regionResult !== null &&
      regionResult.ok &&
      looksLikeRssFeed(regionResult.body));
  if (regionResult !== null && regionResult.ok && looksLikeRssFeed(regionResult.body)) {
    items.push(
      ...parseMetOfficeRss(regionResult.body)
        .map((i) => toAlertItem(i, "regional"))
        .map((i) => ({ ...i, area: regionLabel })),
    );
  }

  const deduped = dedupeItems(items);

  // Any feed that was requested but not read back cleanly is a partial
  // failure — we must not present an incomplete view as "clear".
  if (!ukOk || !regionOk) {
    const some = deduped.length > 0;
    return {
      id: "met-office",
      label: "Severe weather warnings",
      provider: "Met Office",
      attributionUrl: MET_OFFICE_UK_PAGE,
      status: "unavailable",
      fetchedAt,
      message: some
        ? `We could not check every Met Office feed just now, so this may be incomplete.`
        : "We could not reach the Met Office right now.",
      fallbackUrl: MET_OFFICE_UK_PAGE,
      items: deduped,
    };
  }

  const sorted = [...deduped].sort((a, b) => {
    const sev = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sev !== 0) return sev;
    return (b.issuedAt ?? "").localeCompare(a.issuedAt ?? "");
  });

  return {
    id: "met-office",
    label: "Severe weather warnings",
    provider: "Met Office",
    attributionUrl: MET_OFFICE_UK_PAGE,
    status: sorted.length > 0 ? "active" : "clear",
    fetchedAt,
    message:
      sorted.length === 0
        ? `No Met Office warnings for ${regionLabel} or the UK right now.`
        : undefined,
    items: sorted,
  };
}
