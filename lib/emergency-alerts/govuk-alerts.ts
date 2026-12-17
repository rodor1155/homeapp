/*
 * GOV.UK Emergency Alerts (Atom feed).
 *
 * Source: https://www.gov.uk/alerts/feed.atom (Open Government Licence).
 *
 * The feed lists alerts that have been sent, including operator tests and the
 * nationwide tests. We separate the two: an entry whose text says the service
 * is being "tested" is marked as a test; entries that have "stopped sending"
 * are treated as over. Only alerts still in force are surfaced as live items,
 * so an empty feed of live alerts reads as "clear", not "broken".
 */

import type { FetchFn } from "./fetch";
import { httpGet } from "./fetch";
import { extractAttr, extractPrefixedTag, extractTag, htmlToText, splitBlocks } from "./xml";
import { nowIso, parseIso } from "./format";
import { SEVERITY_ORDER } from "./types";
import type { AlertItem, SourceResult } from "./types";

export const GOVUK_ALERTS_FEED_URL = "https://www.gov.uk/alerts/feed.atom";
export const GOVUK_ALERTS_PAGE = "https://www.gov.uk/alerts";
export const GOVUK_CURRENT_ALERTS = "https://www.gov.uk/alerts/current-alerts";

type GovUkEntry = {
  id: string;
  title: string;
  summary: string;
  content: string;
  link: string | null;
  published: string | null;
  updated: string | null;
};

function entryLink(block: string): string | null {
  // Atom <link href="…" /> is self-closing; fall back to <link>…</link>.
  return extractAttr(block, "link", "href") ?? extractTag(block, "link");
}

export function parseGovUkFeed(xml: string): GovUkEntry[] {
  return splitBlocks(xml, "entry").map((block, index) => ({
    id: extractTag(block, "id") ?? entryLink(block) ?? `govuk-${index}`,
    title: htmlToText(extractTag(block, "title") ?? ""),
    summary: htmlToText(extractTag(block, "summary") ?? ""),
    content: htmlToText(extractTag(block, "content") ?? ""),
    link: entryLink(block),
    published: extractTag(block, "published"),
    updated: extractPrefixedTag(block, "updated") ?? extractTag(block, "updated"),
  }));
}

function isTestEntry(entry: GovUkEntry): boolean {
  const text = `${entry.title} ${entry.summary} ${entry.content}`;
  return /testing emergency alerts|test alert|this is a test|siren test/i.test(
    text,
  );
}

function isStopped(entry: GovUkEntry): boolean {
  const text = `${entry.summary} ${entry.content}`;
  return /stopped sending|no longer (in force|being sent)/i.test(text);
}

/** The live-alert reading of the feed: only in-force alerts, tests flagged. */
export function liveGovUkAlerts(
  xml: string,
  now: Date = new Date(),
): {
  items: AlertItem[];
  recentTests: number;
} {
  const entries = parseGovUkFeed(xml);
  const items: AlertItem[] = [];
  let recentTests = 0;

  for (const entry of entries) {
    const test = isTestEntry(entry);
    const stopped = isStopped(entry);
    const issuedAt = entry.published ?? entry.updated;

    if (test) {
      // Recent operator tests are worth flagging so a siren isn't mistaken for
      // a live event, but they are not live alerts.
      if (!stopped && issuedAt && isRecent(issuedAt, now)) recentTests += 1;
      continue;
    }

    if (stopped) continue;

    items.push({
      id: entry.id,
      severity: "severe",
      headline: entry.title || "Emergency alert",
      detail: entry.summary || entry.content || undefined,
      area: entry.title || "United Kingdom",
      scope: "national",
      isTest: false,
      issuedAt: issuedAt ?? undefined,
      link: entry.link ?? GOVUK_CURRENT_ALERTS,
    });
  }

  items.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return { items, recentTests };
}

function isRecent(iso: string, now: Date = new Date()): boolean {
  const date = parseIso(iso);
  if (!date) return false;
  return now.getTime() - date.getTime() < 14 * 24 * 3_600_000;
}

/** A GOV.UK Atom body has a `<feed>` root; an HTML error page does not. */
function looksLikeAtomFeed(body: string): boolean {
  return /<\s*feed(?:\s|>)/i.test(body);
}

export async function loadGovUkAlerts(fetchImpl?: FetchFn): Promise<SourceResult> {
  const fetchedAt = nowIso();
  const result = await httpGet(GOVUK_ALERTS_FEED_URL, { fetchImpl });

  if (!result.ok || !looksLikeAtomFeed(result.body)) {
    return {
      id: "govuk-alerts",
      label: "Emergency alerts",
      provider: "GOV.UK",
      attributionUrl: GOVUK_ALERTS_PAGE,
      status: "unavailable",
      fetchedAt,
      message: "We could not reach the GOV.UK emergency alerts feed right now.",
      fallbackUrl: GOVUK_CURRENT_ALERTS,
      items: [],
    };
  }

  const { items, recentTests } = liveGovUkAlerts(result.body);
  const testNote =
    recentTests > 0
      ? ` ${recentTests} recent test${recentTests === 1 ? "" : "s"} — not a live alert.`
      : "";

  return {
    id: "govuk-alerts",
    label: "Emergency alerts",
    provider: "GOV.UK",
    attributionUrl: GOVUK_ALERTS_PAGE,
    status: items.length > 0 ? "active" : "clear",
    fetchedAt,
    message:
      items.length === 0
        ? `No emergency alerts are being sent in the UK right now.${testNote}`
        : undefined,
    items,
  };
}
