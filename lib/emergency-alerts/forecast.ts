/*
 * Open-Meteo commercial 48-hour local forecast.
 *
 * Server-only, and the ONLY forecast path: the commercial endpoint
 * https://customer-api.open-meteo.com/v1/forecast with an optional
 * OPEN_METEO_API_KEY. There is no free Open-Meteo endpoint anywhere in this
 * codebase, and the key never reaches the client or the logs — the browser
 * only ever sees the parsed, rounded forecast.
 *
 * Coordinates are the coarse one-decimal-place areas from locations.ts, so no
 * precise address is sent. At most ten hourly variables are requested.
 *
 * Without a key the route returns "unconfigured" and the UI falls back to the
 * Met Office local forecast link instead.
 */

import type { FetchFn } from "./fetch";
import { httpGet } from "./fetch";
import { hoursBetween, nowIso } from "./format";
import type { UkLocation } from "./locations";
import type { ForecastHour, ForecastResult, ForecastStatus } from "./types";

export const OPEN_METEO_FORECAST_URL =
  "https://customer-api.open-meteo.com/v1/forecast";

export const MET_OFFICE_FORECAST_URL =
  "https://www.metoffice.gov.uk/weather/forecast/uk";

/** Ten hourly variables, chosen for emergency readiness (not forecasts we sell). */
export const FORECAST_HOURLY_VARIABLES = [
  "temperature_2m",
  "precipitation_probability",
  "precipitation",
  "weather_code",
  "wind_speed_10m",
  "wind_gusts_10m",
  "relative_humidity_2m",
  "surface_pressure",
  "cloud_cover",
  "visibility",
] as const;

export const FORECAST_VARIABLE_COUNT = FORECAST_HOURLY_VARIABLES.length;

/** Hours of forecast we surface (two days). */
export const FORECAST_HOURS = 48;

/** A cache or model run older than this is shown as "outdated". */
export const FORECAST_STALE_AFTER_HOURS = 6;

type HourlyResponse = {
  time?: string[];
  temperature_2m?: (number | null)[];
  precipitation_probability?: (number | null)[];
  precipitation?: (number | null)[];
  weather_code?: (number | null)[];
  wind_speed_10m?: (number | null)[];
  wind_gusts_10m?: (number | null)[];
  relative_humidity_2m?: (number | null)[];
  surface_pressure?: (number | null)[];
  cloud_cover?: (number | null)[];
  visibility?: (number | null)[];
};

type OpenMeteoResponse = {
  hourly?: HourlyResponse;
  timezone?: string;
};

function at(series: (number | null)[] | undefined, index: number): number | null {
  const value = series?.[index];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Parse the Open-Meteo hourly JSON into the rows we render. Pure. */
export function parseForecast(body: string): ForecastHour[] {
  let data: OpenMeteoResponse;
  try {
    data = JSON.parse(body) as OpenMeteoResponse;
  } catch {
    return [];
  }

  const times = data.hourly?.time ?? [];
  const hourly = data.hourly ?? {};
  const hours: ForecastHour[] = [];

  for (let i = 0; i < times.length && i < FORECAST_HOURS; i += 1) {
    const time = times[i];
    if (!time) continue;
    hours.push({
      time,
      temperatureC: at(hourly.temperature_2m, i),
      precipitationProbability: at(hourly.precipitation_probability, i),
      precipitationMm: at(hourly.precipitation, i),
      windSpeedKmh: at(hourly.wind_speed_10m, i),
      windGustsKmh: at(hourly.wind_gusts_10m, i),
      weatherCode: at(hourly.weather_code, i),
    });
  }

  return hours;
}

export function forecastStatusFor(
  fetchedAt: string,
  now: string,
): ForecastStatus {
  if (hoursBetween(fetchedAt, now) > FORECAST_STALE_AFTER_HOURS) return "outdated";
  return "ok";
}

export function forecastUrl(location: UkLocation, apiKey: string | undefined): string {
  const params = new URLSearchParams({
    latitude: location.latitude.toFixed(1),
    longitude: location.longitude.toFixed(1),
    hourly: FORECAST_HOURLY_VARIABLES.join(","),
    // Next 48 hours from the current time (not "2 days from midnight").
    forecast_hours: String(FORECAST_HOURS),
    // Hours arrive in UTC; the client renders them in Europe/London (inc. DST).
    timezone: "UTC",
  });
  if (apiKey) params.set("apikey", apiKey);
  return `${OPEN_METEO_FORECAST_URL}?${params.toString()}`;
}

/** Read the optional key without ever exposing it beyond the server. */
export function openMeteoApiKey(): string | undefined {
  const key = process.env.OPEN_METEO_API_KEY?.trim();
  return key ? key : undefined;
}

export async function loadForecast(
  location: UkLocation,
  fetchImpl?: FetchFn,
): Promise<ForecastResult> {
  const fetchedAt = nowIso();
  const apiKey = openMeteoApiKey();

  if (!apiKey) {
    return {
      status: "unconfigured",
      locationId: location.id,
      locationLabel: location.label,
      fetchedAt,
      hours: [],
      attributionUrl: MET_OFFICE_FORECAST_URL,
      fallbackUrl: MET_OFFICE_FORECAST_URL,
      note: "Local forecast isn't set up, so here's the Met Office forecast for your area instead.",
    };
  }

  const result = await httpGet(forecastUrl(location, apiKey), {
    fetchImpl,
    timeoutMs: 10_000,
    maxBytes: 256 * 1024,
  });

  if (!result.ok) {
    return {
      status: "unavailable",
      locationId: location.id,
      locationLabel: location.label,
      fetchedAt,
      hours: [],
      attributionUrl: MET_OFFICE_FORECAST_URL,
      fallbackUrl: MET_OFFICE_FORECAST_URL,
      note: "We could not reach the forecast provider, so here's the Met Office forecast instead.",
    };
  }

  const hours = parseForecast(result.body);
  if (hours.length === 0) {
    return {
      status: "unavailable",
      locationId: location.id,
      locationLabel: location.label,
      fetchedAt,
      hours: [],
      attributionUrl: MET_OFFICE_FORECAST_URL,
      fallbackUrl: MET_OFFICE_FORECAST_URL,
      note: "The forecast provider returned no data, so here's the Met Office forecast instead.",
    };
  }

  return {
    status: "ok",
    locationId: location.id,
    locationLabel: location.label,
    fetchedAt,
    generatedAt: fetchedAt,
    hours,
    attributionUrl: "https://open-meteo.com/en/attribution",
    note: "Powered by Open-Meteo. Use it as a guide, not a guarantee.",
  };
}
