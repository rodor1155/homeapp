/*
 * Hearth — global major incidents: shared types.
 *
 * Everything in this file is pure data and plain types, safe to import from
 * the server fetch path, the client dashboard and the unit tests. Nothing here
 * touches the network, the database, cookies or the DOM.
 *
 * The feature is a calm, source-backed situational dashboard, not an alert
 * system: incidents are normalised from public agencies (USGS significant
 * earthquakes, NASA EONET), de-duplicated and grouped into a small number of
 * explainable "top issues". Nothing in here ever tells a household to act —
 * that is what the emergency plan and the sibling live-alerts feature are for.
 */

/** The kinds of major incident Hearth tracks. "Other hazard" is the safe
 *  catch-all for EONET events outside the six named buckets. */
export type IncidentCategoryId =
  | "earthquake"
  | "volcano"
  | "wildfire"
  | "severe-storm"
  | "flood"
  | "other-hazard";

/** Coarse region used for the regional filter. "Unknown" is honest when a
 *  source gives no coordinates and no recognisable place name. */
export type RegionId =
  | "europe"
  | "asia"
  | "americas"
  | "africa"
  | "oceania"
  | "unknown";

export type IncidentSource = {
  /** Short attribution, e.g. "USGS event page". */
  label: string;
  /** A fixed https link, already validated against the trusted-host list. */
  url: string;
};

/** What a magnitude number means when it is shown next to an event. */
export type MagnitudeKind = "magnitude" | "wind";

export type Incident = {
  /** Stable id across refreshes (source-scoped, e.g. "usgs:us7000u61t"). */
  id: string;
  category: IncidentCategoryId;
  /** Short headline, e.g. "M 5.4 - 73 km ENE of Dingxi, China". */
  title: string;
  /** Human-readable location, e.g. "Dingxi, China". */
  place: string;
  region: RegionId;
  magnitude: number | null;
  magnitudeKind: MagnitudeKind | null;
  /** ISO 8601 timestamp for when the event happened. */
  occurredAt: string;
  /** ISO 8601 timestamp for when the source last updated it. */
  updatedAt: string;
  /** One or two sentences of source text, clipped to a safe length. */
  summary: string;
  sources: IncidentSource[];
  /** 0..1 significance score; drives the top-issues ordering. */
  score: number;
};

export type TopIssue = {
  id: string;
  title: string;
  summary: string;
  category: IncidentCategoryId;
  region: RegionId;
  /** Plain-English explanation of why this ranks here. */
  reason: string;
  score: number;
  latestAt: string;
  incidentIds: string[];
  sources: IncidentSource[];
};

export type SourceId = "usgs" | "eonet";

export type SourceHealthStatus = "ok" | "stale" | "error" | "empty";

export type SourceHealth = {
  id: SourceId;
  label: string;
  status: SourceHealthStatus;
  message: string;
  checkedAt: string;
};

export type IncidentsFeed = {
  generatedAt: string;
  /** False only when every source failed and there is nothing to show. */
  ok: boolean;
  /** Present only when ok is false. */
  error: string | null;
  incidents: Incident[];
  topIssues: TopIssue[];
  sources: SourceHealth[];
};

export const CATEGORY_LABEL: Record<IncidentCategoryId, string> = {
  earthquake: "Earthquake",
  volcano: "Volcano",
  wildfire: "Wildfire",
  "severe-storm": "Severe storm",
  flood: "Flood",
  "other-hazard": "Other hazard",
};

export const REGION_LABEL: Record<RegionId, string> = {
  europe: "Europe",
  asia: "Asia",
  americas: "Americas",
  africa: "Africa",
  oceania: "Oceania",
  unknown: "Unknown region",
};

/** The six issues we surface at most — one focused, explainable list. */
export const MAX_TOP_ISSUES = 6;

/** Human label for the two agencies we ingest from. */
export const SOURCE_LABEL: Record<SourceId, string> = {
  usgs: "USGS significant earthquakes",
  eonet: "NASA EONET",
};

/** A household member's personal, device-local view of the dashboard. Notes
 *  are private by default and only exported when the user opts in. */
export type IncidentUserState = {
  version: 1;
  /** Incident ids the user has bookmarked. */
  bookmarked: string[];
  /** Incident ids the user is following (watch closely). */
  following: string[];
  /** Incident ids the user has muted (kept, but out of the way). */
  muted: string[];
  /** Incident ids the user has marked as read. */
  read: string[];
  /** Private notes keyed by incident id. */
  notes: Record<string, string>;
  /** Lower-case personal keywords the user wants surfaced. */
  watchlist: string[];
};
