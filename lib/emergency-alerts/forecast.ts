/*
 * Apple WeatherKit REST 48-hour local forecast.
 *
 * Server-only: https://weatherkit.apple.com/api/v1/weather/en-GB/{lat}/{lon}
 * with ES256 developer tokens from WEATHERKIT_* env vars. Credentials never
 * reach the client or logs — the browser only sees parsed, rounded forecast rows.
 *
 * Coordinates are the coarse one-decimal areas from locations.ts. conditionCode
 * values are mapped to WMO weather codes for display only (an approximation,
 * not a spec-perfect equivalence).
 *
 * Without WeatherKit credentials the route returns "unconfigured" and the UI
 * falls back to the Met Office local forecast link.
 */

import { createPrivateKey, sign } from "node:crypto";

import type { FetchFn } from "./fetch";
import { httpGet } from "./fetch";
import { hoursBetween, nowIso } from "./format";
import type { UkLocation } from "./locations";
import type { ForecastHour, ForecastResult, ForecastStatus } from "./types";

export const WEATHERKIT_FORECAST_BASE =
  "https://weatherkit.apple.com/api/v1/weather/en-GB";

export const WEATHERKIT_ATTRIBUTION_URL =
  "https://developer.apple.com/weatherkit/data-source-attribution/";

export const MET_OFFICE_FORECAST_URL =
  "https://www.metoffice.gov.uk/weather/forecast/uk";

export const WEATHERKIT_FORECAST_NOTE =
  "Weather data provided by \uF8FFWeather. Use it as a guide, not a guarantee.";

/** Hours of forecast we surface (two days). */
export const FORECAST_HOURS = 48;

/** A cache or model run older than this is shown as "outdated". */
export const FORECAST_STALE_AFTER_HOURS = 6;

type WeatherKitHour = {
  forecastStart?: string;
  temperature?: number | null;
  precipitationChance?: number | null;
  precipitationAmount?: number | null;
  windSpeed?: number | null;
  windGust?: number | null;
  conditionCode?: string | null;
};

type WeatherKitResponse = {
  forecastHourly?: {
    hours?: WeatherKitHour[];
  };
};

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Maps WeatherKit conditionCode to WMO-like codes for existing UI icons.
 * PascalCase / camelCase accepted case-insensitively. Display approximation only.
 */
export function mapConditionCodeToWmo(conditionCode: string | null | undefined): number | null {
  if (conditionCode == null || conditionCode === "") return null;
  const normalized = conditionCode.toLowerCase().replace(/[^a-z]/g, "");

  const table: Record<string, number | null> = {
    clear: 0,
    mostlyclear: 1,
    partlycloudy: 2,
    mostlycloudy: 3,
    cloudy: 3,
    breezy: 3,
    windy: 3,
    foggy: 45,
    haze: 45,
    smoky: 45,
    blowingdust: 45,
    drizzle: 53,
    freezingdrizzle: 53,
    rain: 61,
    sunshowers: 61,
    heavyrain: 65,
    freezingrain: 66,
    sleet: 68,
    wintrymix: 68,
    snow: 71,
    flurries: 71,
    sunflurries: 71,
    heavysnow: 75,
    blizzard: 75,
    blowingsnow: 75,
    isolatedthunderstorms: 95,
    scatteredthunderstorms: 95,
    thunderstorms: 95,
    strongstorms: 95,
    hail: 95,
    tropicalstorm: 99,
    hurricane: 99,
    hot: 0,
    frigid: 0,
    unknown: null,
  };

  if (Object.prototype.hasOwnProperty.call(table, normalized)) {
    return table[normalized] ?? null;
  }
  return null;
}

function precipitationProbabilityPercent(chance: number | null): number | null {
  if (chance == null) return null;
  const pct = Math.round(chance * 100);
  if (pct < 0) return 0;
  if (pct > 100) return 100;
  return pct;
}

/** Parse WeatherKit forecastHourly JSON into the rows we render. Pure. */
export function parseForecast(body: string): ForecastHour[] {
  let data: WeatherKitResponse;
  try {
    data = JSON.parse(body) as WeatherKitResponse;
  } catch {
    return [];
  }

  const rawHours = data.forecastHourly?.hours ?? [];
  const hours: ForecastHour[] = [];

  for (let i = 0; i < rawHours.length && i < FORECAST_HOURS; i += 1) {
    const row = rawHours[i];
    const time = row?.forecastStart;
    if (!time) continue;
    hours.push({
      time,
      temperatureC: finiteNumber(row.temperature),
      precipitationProbability: precipitationProbabilityPercent(
        finiteNumber(row.precipitationChance),
      ),
      precipitationMm: finiteNumber(row.precipitationAmount),
      windSpeedKmh: finiteNumber(row.windSpeed),
      windGustsKmh: finiteNumber(row.windGust),
      weatherCode: mapConditionCodeToWmo(row.conditionCode),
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

/** UTC hour window for the next FORECAST_HOURS hours from `now`. */
export function forecastHourlyWindow(now: Date): {
  hourlyStart: string;
  hourlyEnd: string;
} {
  const start = new Date(now);
  start.setUTCMinutes(0, 0, 0);
  const end = new Date(start.getTime() + FORECAST_HOURS * 60 * 60 * 1000);
  return {
    hourlyStart: start.toISOString(),
    hourlyEnd: end.toISOString(),
  };
}

export function forecastUrl(
  location: UkLocation,
  hourlyWindow?: { hourlyStart: string; hourlyEnd: string },
): string {
  const window = hourlyWindow ?? forecastHourlyWindow(new Date());
  const lat = location.latitude.toFixed(1);
  const lon = location.longitude.toFixed(1);
  const params = new URLSearchParams({
    dataSets: "forecastHourly",
    country: "GB",
    timezone: "Europe/London",
    hourlyStart: window.hourlyStart,
    hourlyEnd: window.hourlyEnd,
  });
  return `${WEATHERKIT_FORECAST_BASE}/${lat}/${lon}?${params.toString()}`;
}

function base64url(data: Buffer | string): string {
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : data;
  return buf.toString("base64url");
}

/** Builds the WeatherKit REST Bearer token (ES256). Never log the return value. */
export function buildWeatherKitDeveloperToken(
  privateKeyPem: string,
  keyId: string,
  teamId: string,
  serviceId: string,
  nowSeconds: number,
): string {
  const header = {
    alg: "ES256",
    kid: keyId,
    id: `${teamId}.${serviceId}`,
  };
  const payload = {
    iss: teamId,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
    sub: serviceId,
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const key = createPrivateKey(privateKeyPem);
  const signature = sign("sha256", Buffer.from(signingInput, "utf8"), {
    key,
    dsaEncoding: "ieee-p1363",
  });
  return `${signingInput}.${base64url(signature)}`;
}

export type WeatherKitCredentials = {
  privateKeyPem: string;
  keyId: string;
  teamId: string;
  serviceId: string;
};

/** Reads WeatherKit env; returns null when any required value is missing. */
export function weatherKitCredentials(): WeatherKitCredentials | null {
  const keyId = process.env.WEATHERKIT_KEY_ID?.trim();
  const teamId = process.env.WEATHERKIT_TEAM_ID?.trim();
  const serviceId = process.env.WEATHERKIT_SERVICE_ID?.trim();
  const rawKey = process.env.WEATHERKIT_PRIVATE_KEY?.trim();
  if (!keyId || !teamId || !serviceId || !rawKey) return null;
  const privateKeyPem = rawKey.replace(/\\n/g, "\n");
  return { privateKeyPem, keyId, teamId, serviceId };
}

const UNCONFIGURED_NOTE =
  "Local forecast isn't set up, so here's the Met Office forecast for your area instead.";

export async function loadForecast(
  location: UkLocation,
  fetchImpl?: FetchFn,
): Promise<ForecastResult> {
  const fetchedAt = nowIso();
  const credentials = weatherKitCredentials();

  if (!credentials) {
    return {
      status: "unconfigured",
      locationId: location.id,
      locationLabel: location.label,
      fetchedAt,
      hours: [],
      attributionUrl: MET_OFFICE_FORECAST_URL,
      fallbackUrl: MET_OFFICE_FORECAST_URL,
      note: UNCONFIGURED_NOTE,
    };
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  let token: string;
  try {
    token = buildWeatherKitDeveloperToken(
      credentials.privateKeyPem,
      credentials.keyId,
      credentials.teamId,
      credentials.serviceId,
      nowSeconds,
    );
  } catch {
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

  const result = await httpGet(forecastUrl(location), {
    fetchImpl,
    timeoutMs: 10_000,
    maxBytes: 256 * 1024,
    headers: {
      Authorization: `Bearer ${token}`,
    },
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
    attributionUrl: WEATHERKIT_ATTRIBUTION_URL,
    note: WEATHERKIT_FORECAST_NOTE,
  };
}