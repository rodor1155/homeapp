/*
 * Hearth — global major incidents: export builders.
 *
 * Both builders are client-safe and pure: they turn a feed plus the user's
 * device-local state into a download. Private notes are excluded by default
 * and only appear when `includeNotes` is true, so a shared or printed export
 * never leaks a personal note by accident.
 */

import type {
  Incident,
  IncidentUserState,
  IncidentsFeed,
  TopIssue,
} from "@/lib/emergency-incidents/types";
import { CATEGORY_LABEL, REGION_LABEL } from "@/lib/emergency-incidents/types";

export type ExportOptions = {
  includeNotes?: boolean;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeUrl(value: string): string {
  // Only https links ever reach here (sources were sanitised on ingest), but
  // the HTML is self-contained so keep any stray value inert too.
  return escapeHtml(value);
}

/** A plain, serialisable snapshot of the dashboard. Notes are opt-in. */
export function buildIncidentsExportJson(
  feed: IncidentsFeed,
  userState: IncidentUserState,
  options: ExportOptions = {},
): Record<string, unknown> {
  const liveIds = new Set(feed.incidents.map((incident) => incident.id));
  const history = Object.entries(userState.history)
    .filter(([id]) => !liveIds.has(id))
    .map(([id, entry]) => ({
      id,
      status: "previously seen",
      lastSeenAt: entry.lastSeenAt,
      incident: incidentToJson(entry.incident),
    }));
  const payload: Record<string, unknown> = {
    app: "Hearth",
    title: "Major incidents",
    generatedAt: feed.generatedAt,
    topIssues: feed.topIssues.map((issue) => issueToJson(issue)),
    incidents: feed.incidents.map((incident) => incidentToJson(incident)),
    history,
  };
  if (options.includeNotes) {
    payload.notes = { ...userState.notes };
  }
  return payload;
}

function issueToJson(issue: TopIssue): Record<string, unknown> {
  return {
    id: issue.id,
    title: issue.title,
    summary: issue.summary,
    category: CATEGORY_LABEL[issue.category],
    region: REGION_LABEL[issue.region],
    reason: issue.reason,
    latestAt: issue.latestAt,
    sources: issue.sources.map((source) => ({ label: source.label, url: source.url })),
  };
}

function incidentToJson(incident: Incident): Record<string, unknown> {
  return {
    id: incident.id,
    title: incident.title,
    place: incident.place,
    category: CATEGORY_LABEL[incident.category],
    region: REGION_LABEL[incident.region],
    occurredAt: incident.occurredAt,
    updatedAt: incident.updatedAt,
    ...(incident.affected != null ? { affected: incident.affected } : {}),
    summary: incident.summary,
    sources: incident.sources.map((source) => ({ label: source.label, url: source.url })),
  };
}

/** A self-contained HTML page: no scripts, no stylesheets, no external
 *  resources, everything user-origin escaped. */
export function buildIncidentsHtml(
  feed: IncidentsFeed,
  userState: IncidentUserState,
  options: ExportOptions = {},
): string {
  const includeNotes = options.includeNotes === true;

  const issueRows = feed.topIssues
    .map(
      (issue) => `
    <section class="issue">
      <h2>${escapeHtml(issue.title)}</h2>
      <p class="meta">${escapeHtml(CATEGORY_LABEL[issue.category])} · ${escapeHtml(
        REGION_LABEL[issue.region],
      )} · ${escapeHtml(formatDate(issue.latestAt))}</p>
      <p class="reason">${escapeHtml(issue.reason)}</p>
      <p>${escapeHtml(issue.summary)}</p>
      ${sourcesHtml(issue.sources)}
    </section>`,
    )
    .join("\n");

  const liveIds = new Set(feed.incidents.map((incident) => incident.id));

  const incidentRows = feed.incidents
    .map(
      (incident) => `
    <article class="incident">
      <h3>${escapeHtml(incident.title)}</h3>
      <p class="meta">${incidentMetaHtml(incident)}</p>
      <p>${escapeHtml(incident.summary)}</p>
      ${sourcesHtml(incident.sources)}
      ${includeNotes && userState.notes[incident.id] ? `<p class="note"><strong>Note</strong> ${escapeHtml(userState.notes[incident.id])}</p>` : ""}
    </article>`,
    )
    .join("\n");

  const historyRows = Object.entries(userState.history)
    .filter(([id]) => !liveIds.has(id))
    .map(([id, entry]) => {
      const incident = entry.incident;
      return `
    <article class="incident history">
      <h3>${escapeHtml(incident.title)} <span class="badge">Previously seen</span></h3>
      <p class="meta">${incidentMetaHtml(incident)} · last seen ${escapeHtml(
        formatDate(entry.lastSeenAt),
      )}</p>
      <p>${escapeHtml(incident.summary)}</p>
      ${sourcesHtml(incident.sources)}
      ${includeNotes && userState.notes[id] ? `<p class="note"><strong>Note</strong> ${escapeHtml(userState.notes[id])}</p>` : ""}
    </article>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Hearth — major incidents</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; color: #1f2a44; max-width: 40rem; margin: 0 auto; padding: 1.25rem; line-height: 1.5; }
  h1 { font-size: 1.4rem; }
  h2 { font-size: 1.1rem; margin: 0 0 0.25rem; }
  h3 { font-size: 1rem; margin: 0 0 0.25rem; }
  .issue, .incident { border: 1px solid #e6e8ee; border-radius: 12px; padding: 0.9rem 1rem; margin: 0.75rem 0; }
  .incident.history { background: #f4f5f8; border-style: dashed; }
  .badge { display: inline-block; font-size: 0.7rem; font-weight: 600; color: #5b6478; border: 1px solid #c9cdd8; border-radius: 999px; padding: 0.05rem 0.5rem; vertical-align: middle; }
  .meta { color: #5b6478; font-size: 0.8rem; margin: 0 0 0.4rem; }
  .reason { font-weight: 600; margin: 0 0 0.4rem; }
  .note { background: #f6f1e7; border-radius: 8px; padding: 0.6rem 0.75rem; }
  ul.sources { margin: 0.4rem 0 0; padding-left: 1.1rem; font-size: 0.85rem; }
  .footer { color: #8b93a5; font-size: 0.8rem; margin-top: 1.5rem; }
</style>
</head>
<body>
<h1>Major incidents</h1>
<p class="meta">Saved from Hearth on ${escapeHtml(formatDate(feed.generatedAt))}.</p>
<section>
<h2>Top issues</h2>
${issueRows || "<p>No current top issues.</p>"}
</section>
<section>
<h2>All incidents</h2>
${incidentRows || "<p>No current incidents.</p>"}
</section>
${historyRows ? `<section>
<h2>Previously seen</h2>
${historyRows}
</section>` : ""}
<p class="footer">Source-backed situational awareness from public agencies (USGS, NASA EONET and UK Power Networks — CC BY 4.0). This is not a warning or an instruction to act — follow local official guidance.</p>
</body>
</html>`;
}

function sourcesHtml(sources: TopIssue["sources"]): string {
  if (sources.length === 0) return "";
  const items = sources
    .map(
      (source) =>
        `<li><a href="${escapeUrl(source.url)}">${escapeHtml(source.label)}</a></li>`,
    )
    .join("");
  return `<ul class="sources">${items}</ul>`;
}

function incidentMetaHtml(incident: Incident): string {
  const parts = [
    escapeHtml(CATEGORY_LABEL[incident.category]),
    escapeHtml(REGION_LABEL[incident.region]),
    escapeHtml(formatDate(incident.occurredAt)),
  ];
  if (incident.affected != null) {
    parts.push(`${incident.affected} properties off`);
  }
  return parts.join(" · ");
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
