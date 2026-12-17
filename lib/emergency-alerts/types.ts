/*
 * Hearth — live alerts & local forecast.
 *
 * Shared types for the emergency-readiness dashboard. Everything here is plain
 * data: no network, no database, no cookies, no DOM. Keeping the shapes here
 * (rather than inside each source) lets the server, the client and the tests
 * read one definition and keeps the parsing modules unit-testable offline.
 */

/** The individual live sources shown on the dashboard. */
export type SourceId =
  | "met-office"
  | "flood-england"
  | "flood-nearby"
  | "flood-wales"
  | "flood-scotland"
  | "flood-ni"
  | "govuk-alerts"
  | "health-heat"
  | "health-cold"
  | "grid-frequency";

/**
 * How a source looks right now. Drives the pill colour and the copy.
 *
 * `active` means live warnings/alerts are in force; `clear` means the source
 * was checked and nothing is in force; `info` is live data that is purely
 * informational (the grid frequency) and must never read as "no problem".
 */
export type SourceStatus =
  | "active"
  | "clear"
  | "info"
  | "unavailable"
  | "outdated"
  | "unconfigured";

/** Ordered from most to least urgent. `info` is informational only. */
export type AlertSeverity = "severe" | "warning" | "alert" | "info";

export type AlertScope = "national" | "regional";

export type AlertItem = {
  /** Stable id within a source (feed guid, warning id, atom entry id, …). */
  id: string;
  severity: AlertSeverity;
  headline: string;
  /** Optional longer explanation, kept short for a phone. */
  detail?: string;
  /** The place the alert covers ("London & South East England", "River Colne"). */
  area: string;
  scope: AlertScope;
  /** True when this is a test of the alerting system, not a live event. */
  isTest?: boolean;
  /** ISO timestamp the alert was issued/updated, when the source gives one. */
  issuedAt?: string;
  /** Official page to read the full alert. Always a direct official link. */
  link?: string;
};

export type SourceResult = {
  id: SourceId;
  label: string;
  /** Who published it — the attribution we must show (OGL / Crown / provider). */
  provider: string;
  /** Link to the provider's terms, licence or the source itself. */
  attributionUrl: string;
  status: SourceStatus;
  /** ISO timestamp of when we fetched/checked this source. */
  fetchedAt: string;
  /** Calm plain-English note for this source ("No warnings right now."). */
  message?: string;
  /** Where to send people when the live source is unavailable or unset up. */
  fallbackUrl?: string;
  items: AlertItem[];
  /** Required licence text to show verbatim (e.g. the Elexon BMRS line). */
  attributionNote?: string;
  /** Informational metric (only the grid-frequency source). */
  metric?: GridFrequencyMetric;
};

/** One observation of the GB national grid frequency (Elexon BMRS). */
export type GridFrequencyReading = {
  /** ISO timestamp of the observation (UTC). */
  time: string;
  /** Frequency in hertz. */
  frequencyHz: number;
};

/** The informational grid-frequency metric shown in the UI. */
export type GridFrequencyMetric = {
  /** Newest valid observation. */
  currentHz: number;
  /** ISO timestamp of that newest observation (UTC). */
  observedAt: string;
  minHz: number;
  maxHz: number;
  /** Mini history over the fetched window (oldest → newest). */
  history: GridFrequencyReading[];
};

/** One hour of the 48-hour local forecast. */
export type ForecastHour = {
  /** ISO timestamp of the hour. */
  time: string;
  temperatureC: number | null;
  precipitationProbability: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  windGustsKmh: number | null;
  weatherCode: number | null;
};

export type ForecastStatus = "ok" | "outdated" | "unconfigured" | "unavailable";

export type ForecastResult = {
  status: ForecastStatus;
  locationId: string;
  locationLabel: string;
  /** ISO timestamp of when we fetched. */
  fetchedAt: string;
  /** ISO timestamp the provider generated the run, when it tells us. */
  generatedAt?: string;
  hours: ForecastHour[];
  attributionUrl: string;
  /** Official local forecast to fall back to when the forecast is off. */
  fallbackUrl?: string;
  /** Short calm note (why it is off, or which provider served it). */
  note?: string;
};

/** The full payload the dashboard renders in one go. */
export type AlertsPayload = {
  generatedAt: string;
  areaId: string;
  areaLabel: string;
  nation: string;
  sources: SourceResult[];
};

export const SEVERITY_ORDER: Record<AlertSeverity, number> = {
  severe: 0,
  warning: 1,
  alert: 2,
  info: 3,
};
