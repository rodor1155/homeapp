/*
 * Forecast display helpers — pure, client-safe, no DOM.
 *
 * Turns the parsed hourly rows into the short day summaries and per-hour labels
 * the phone screen shows. WMO weather codes are bucketed into a small set of
 * plain-English labels + icon keys (the icon key is mapped to a lucide icon in
 * the client, so this module stays UI-framework-free and unit-testable).
 */

import { forecastDayKey } from "./format";
import type { ForecastHour } from "./types";

export type WeatherKind =
  | "clear"
  | "partly"
  | "cloud"
  | "fog"
  | "drizzle"
  | "rain"
  | "snow"
  | "thunder"
  | "unknown";

export type DaySummary = {
  day: string;
  minC: number | null;
  maxC: number | null;
  maxRainProbability: number | null;
  maxWindGustKmh: number | null;
  kind: WeatherKind;
};

export function weatherKind(code: number | null): WeatherKind {
  if (code === null || code === undefined) return "unknown";
  if (code === 0) return "clear";
  if (code === 1) return "partly";
  if (code === 2) return "partly";
  if (code === 3) return "cloud";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if (
    (code >= 61 && code <= 67) ||
    (code >= 80 && code <= 82)
  ) {
    return "rain";
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95 && code <= 99) return "thunder";
  return "unknown";
}

export function weatherLabel(code: number | null): string {
  switch (weatherKind(code)) {
    case "clear":
      return "Clear";
    case "partly":
      return "Partly cloudy";
    case "cloud":
      return "Cloudy";
    case "fog":
      return "Fog";
    case "drizzle":
      return "Drizzle";
    case "rain":
      return "Rain";
    case "snow":
      return "Snow";
    case "thunder":
      return "Thunder";
    default:
      return "—";
  }
}

/** Plain-English label for a bucketed kind, without needing a WMO code. */
export function weatherKindLabel(kind: WeatherKind): string {
  switch (kind) {
    case "clear":
      return "Clear";
    case "partly":
      return "Partly cloudy";
    case "cloud":
      return "Cloudy";
    case "fog":
      return "Fog";
    case "drizzle":
      return "Drizzle";
    case "rain":
      return "Rain";
    case "snow":
      return "Snow";
    case "thunder":
      return "Thunder";
    default:
      return "—";
  }
}

/** The dominant kind for a set of hours (the most "weathery" one present). */
export function dominantKind(kinds: WeatherKind[]): WeatherKind {
  const rank: Record<WeatherKind, number> = {
    thunder: 8,
    snow: 7,
    rain: 6,
    drizzle: 5,
    fog: 4,
    cloud: 3,
    partly: 2,
    clear: 1,
    unknown: 0,
  };
  let best: WeatherKind = "unknown";
  for (const kind of kinds) {
    if (rank[kind] > rank[best]) best = kind;
  }
  return best;
}

function minMax(values: (number | null)[]): {
  min: number | null;
  max: number | null;
} {
  let min: number | null = null;
  let max: number | null = null;
  for (const value of values) {
    if (value === null) continue;
    if (min === null || value < min) min = value;
    if (max === null || value > max) max = value;
  }
  return { min, max };
}

/** Group the 48 hours into Europe/London day buckets with the figures shown. */
export function summariseForecast(hours: ForecastHour[]): DaySummary[] {
  const byDay = new Map<string, ForecastHour[]>();
  for (const hour of hours) {
    const datePart = forecastDayKey(hour.time);
    const bucket = byDay.get(datePart) ?? [];
    bucket.push(hour);
    byDay.set(datePart, bucket);
  }

  const summaries: DaySummary[] = [];
  for (const [datePart, bucket] of byDay) {
    const temps = minMax(bucket.map((h) => h.temperatureC));
    const rain = minMax(bucket.map((h) => h.precipitationProbability));
    const gusts = minMax(bucket.map((h) => h.windGustsKmh));
    summaries.push({
      day: datePart,
      minC: temps.min,
      maxC: temps.max,
      maxRainProbability: rain.max,
      maxWindGustKmh: gusts.max,
      kind: dominantKind(bucket.map((h) => weatherKind(h.weatherCode))),
    });
  }
  return summaries;
}
