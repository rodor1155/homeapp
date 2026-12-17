/*
 * Small, dependency-free helpers shared by the server and the client.
 * No date libraries — Intl and Date cover the UK en-GB formatting we need.
 */

/** Current time as an ISO string (injected in tests). */
export function nowIso(now: Date = new Date()): string {
  return now.toISOString();
}

/** Parses an ISO-ish timestamp; returns null when it is unreadable. */
export function parseIso(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Whole (fractional) hours from `from` to `to`. */
export function hoursBetween(from: string, to: string): number {
  const a = parseIso(from);
  const b = parseIso(to);
  if (!a || !b) return Number.POSITIVE_INFINITY;
  return (b.getTime() - a.getTime()) / 3_600_000;
}

/**
 * "17 Dec, 14:05" in UK form. Falls back to the raw string when unparseable so
 * a bad upstream timestamp can never blank the UI.
 */
export function formatUkDayClock(iso: string | undefined | null): string {
  const date = parseIso(iso);
  if (!date) return iso ?? "";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/** "14:05" — just the clock, for the hourly forecast rows. */
export function formatClock(iso: string): string {
  const date = parseIso(iso);
  if (!date) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/** "Wed 17 Dec" for forecast day headers. */
export function formatWeekday(iso: string): string {
  const date = parseIso(iso);
  if (!date) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date);
}

/**
 * Forecast hours arrive from Open-Meteo as "2026-12-17T00:00" in the area's
 * local time (no offset). Format the clock part directly so we never shift it
 * across a timezone boundary.
 */
export function forecastClock(time: string): string {
  const match = /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/.exec(time);
  return match ? match[1] : time;
}

/** "Wed 17 Dec" for a forecast hour, from its date part. */
export function forecastDayLabel(time: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(time);
  if (!match) return time;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date);
}

/**
 * A stable signature of user-facing content, for the "changed since your last
 * look" nudge. JSON-serialisable values only.
 */
export function fingerprint(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
