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
  const upper = text.toUpperCase();
  if (upper.includes("RED")) return "severe";
  if (upper.includes("AMBER")) return "warning";
  if (upper.includes("YELLOW")) return "alert";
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

/** Loads national + regional feeds and folds them into one source result. */
export async function loadMetOffice(
  regionCode: string,
  fetchImpl?: FetchFn,
): Promise<SourceResult> {
  const fetchedAt = nowIso();
  const regionLabel = metOfficeRegionLabel(regionCode);

  const [ukResult, regionResult] = await Promise.all([
    httpGet(`${MET_OFFICE_RSS_BASE}UK`, { fetchImpl }),
    regionCode === "UK"
      ? Promise.resolve(null as HttpResult | null)
      : httpGet(`${MET_OFFICE_RSS_BASE}${regionCode}`, { fetchImpl }),
  ]);

  const items: AlertItem[] = [];

  if (ukResult.ok) {
    const parsed = parseMetOfficeRss(ukResult.body);
    items.push(...parsed.map((i) => toAlertItem(i, "national")));
  }
  if (regionResult && regionResult.ok) {
    const parsed = parseMetOfficeRss(regionResult.body);
    items.push(
      ...parsed.map((i) => toAlertItem(i, "regional")).map((i) => ({
        ...i,
        area: regionLabel,
      })),
    );
  }

  // Both feeds unreachable → the source is unavailable, not "clear".
  const bothFailed = !ukResult.ok && (!regionResult || !regionResult.ok);
  if (bothFailed) {
    return {
      id: "met-office",
      label: "Severe weather warnings",
      provider: "Met Office",
      attributionUrl: MET_OFFICE_UK_PAGE,
      status: "unavailable",
      fetchedAt,
      message: "We could not reach the Met Office right now.",
      fallbackUrl: MET_OFFICE_UK_PAGE,
      items: [],
    };
  }

  const sorted = [...items].sort((a, b) => {
    const sev = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sev !== 0) return sev;
    return (b.issuedAt ?? "").localeCompare(a.issuedAt ?? "");
  });

  return {
    id: "met-office",
    label: "Severe weather warnings",
    provider: "Met Office",
    attributionUrl: MET_OFFICE_UK_PAGE,
    status: "clear",
    fetchedAt,
    message:
      sorted.length === 0
        ? `No Met Office warnings for ${regionLabel} or the UK right now.`
        : undefined,
    items: sorted,
  };
}
