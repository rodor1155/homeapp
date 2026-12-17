import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it, vi } from "vitest";
import {
  FORECAST_HOURS,
  WEATHERKIT_ATTRIBUTION_URL,
  WEATHERKIT_FORECAST_NOTE,
  buildWeatherKitDeveloperToken,
  forecastHourlyWindow,
  forecastStatusFor,
  forecastUrl,
  loadForecast,
  mapConditionCodeToWmo,
  parseForecast,
  weatherKitCredentials,
} from "@/lib/emergency-alerts/forecast";
import { locationById } from "@/lib/emergency-alerts/locations";

const RESPONSE = JSON.stringify({
  forecastHourly: {
    hours: [
      {
        forecastStart: "2026-12-17T00:00:00Z",
        temperature: 4.2,
        precipitationChance: 0.1,
        precipitationAmount: 0,
        windSpeed: 9.1,
        windGust: 14.2,
        conditionCode: "Clear",
      },
      {
        forecastStart: "2026-12-17T01:00:00Z",
        temperature: 3.8,
        precipitationChance: 0.605,
        precipitationAmount: 0.4,
        windSpeed: 12.3,
        windGust: 20.1,
        conditionCode: "Rain",
      },
    ],
  },
});

const { privateKey: testPrivateKey } = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
});
const TEST_PRIVATE_KEY_PEM = testPrivateKey.export({
  type: "pkcs8",
  format: "pem",
}) as string;

function setWeatherKitEnv(overrides?: { omit?: keyof NodeJS.ProcessEnv }) {
  process.env.WEATHERKIT_KEY_ID = "TESTKEYID";
  process.env.WEATHERKIT_TEAM_ID = "TEAM123456";
  process.env.WEATHERKIT_SERVICE_ID = "com.example.hearth.weather";
  process.env.WEATHERKIT_PRIVATE_KEY = TEST_PRIVATE_KEY_PEM.replace(/\n/g, "\\n");
  if (overrides?.omit === "WEATHERKIT_PRIVATE_KEY") delete process.env.WEATHERKIT_PRIVATE_KEY;
}

function clearWeatherKitEnv() {
  delete process.env.WEATHERKIT_KEY_ID;
  delete process.env.WEATHERKIT_TEAM_ID;
  delete process.env.WEATHERKIT_SERVICE_ID;
  delete process.env.WEATHERKIT_PRIVATE_KEY;
}

describe("mapConditionCodeToWmo", () => {
  it("maps common codes case-insensitively", () => {
    expect(mapConditionCodeToWmo("Clear")).toBe(0);
    expect(mapConditionCodeToWmo("mostlyClear")).toBe(1);
    expect(mapConditionCodeToWmo("PARTLYCLOUDY")).toBe(2);
    expect(mapConditionCodeToWmo("HeavyRain")).toBe(65);
    expect(mapConditionCodeToWmo("isolatedThunderstorms")).toBe(95);
    expect(mapConditionCodeToWmo("unknown")).toBeNull();
    expect(mapConditionCodeToWmo("notARealCode")).toBeNull();
  });
});

describe("parseForecast", () => {
  it("maps WeatherKit hourly rows into forecast hours", () => {
    const hours = parseForecast(RESPONSE);
    expect(hours).toHaveLength(2);
    expect(hours[0]).toEqual({
      time: "2026-12-17T00:00:00Z",
      temperatureC: 4.2,
      precipitationProbability: 10,
      precipitationMm: 0,
      windSpeedKmh: 9.1,
      windGustsKmh: 14.2,
      weatherCode: 0,
    });
    expect(hours[1].precipitationProbability).toBe(61);
    expect(hours[1].weatherCode).toBe(61);
  });

  it("returns empty on malformed JSON", () => {
    expect(parseForecast("nope")).toHaveLength(0);
  });

  it("returns empty when hours are missing", () => {
    expect(parseForecast("{}")).toHaveLength(0);
  });
});

describe("forecastHourlyWindow", () => {
  it("starts at the UTC hour boundary and spans 48 hours", () => {
    const now = new Date("2026-12-17T16:42:33.123Z");
    const window = forecastHourlyWindow(now);
    expect(window.hourlyStart).toBe("2026-12-17T16:00:00.000Z");
    expect(window.hourlyEnd).toBe("2026-12-19T16:00:00.000Z");
    const startMs = Date.parse(window.hourlyStart);
    const endMs = Date.parse(window.hourlyEnd);
    expect((endMs - startMs) / (60 * 60 * 1000)).toBe(FORECAST_HOURS);
  });
});

describe("forecastUrl", () => {
  const loc = locationById("london");
  const window = {
    hourlyStart: "2026-12-17T16:00:00.000Z",
    hourlyEnd: "2026-12-19T16:00:00.000Z",
  };

  it("targets WeatherKit with rounded coordinates and query params", () => {
    const url = forecastUrl(loc, window);
    expect(url).toContain("weatherkit.apple.com/api/v1/weather/en-GB/51.5/-0.1");
    const params = new URL(url).searchParams;
    expect(params.get("dataSets")).toBe("forecastHourly");
    expect(params.get("country")).toBe("GB");
    expect(params.get("timezone")).toBe("Europe/London");
    expect(params.get("hourlyStart")).toBe(window.hourlyStart);
    expect(params.get("hourlyEnd")).toBe(window.hourlyEnd);
  });
});

describe("forecastStatusFor", () => {
  it("marks data older than the threshold as outdated", () => {
    expect(forecastStatusFor("2026-12-17T00:00:00Z", "2026-12-17T12:00:00Z")).toBe(
      "outdated",
    );
    expect(forecastStatusFor("2026-12-17T11:00:00Z", "2026-12-17T12:00:00Z")).toBe(
      "ok",
    );
  });
});

describe("buildWeatherKitDeveloperToken", () => {
  it("uses ES256 header and expected claims", () => {
    const token = buildWeatherKitDeveloperToken(
      TEST_PRIVATE_KEY_PEM,
      "KEYID1",
      "TEAM999",
      "service.id",
      1_700_000_000,
    );
    const [headerB64, payloadB64] = token.split(".");
    expect(headerB64).toBeTruthy();
    expect(payloadB64).toBeTruthy();
    const header = JSON.parse(Buffer.from(headerB64, "base64url").toString()) as {
      alg: string;
      kid: string;
      id: string;
    };
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString()) as {
      iss: string;
      iat: number;
      exp: number;
      sub: string;
    };
    expect(header).toEqual({
      alg: "ES256",
      kid: "KEYID1",
      id: "TEAM999.service.id",
    });
    expect(payload).toEqual({
      iss: "TEAM999",
      iat: 1_700_000_000,
      exp: 1_700_000_000 + 3600,
      sub: "service.id",
    });
    expect(token.split(".")).toHaveLength(3);
  });
});

describe("weatherKitCredentials", () => {
  it("returns null when any env var is missing", () => {
    clearWeatherKitEnv();
    expect(weatherKitCredentials()).toBeNull();
    setWeatherKitEnv();
    expect(weatherKitCredentials()).not.toBeNull();
    clearWeatherKitEnv();
  });
});

describe("loadForecast", () => {
  it("returns unconfigured with the Met Office fallback when credentials are missing", async () => {
    clearWeatherKitEnv();
    const result = await loadForecast(locationById("london"));
    expect(result.status).toBe("unconfigured");
    expect(result.fallbackUrl).toContain("metoffice.gov.uk");
    expect(result.hours).toHaveLength(0);
  });

  it("parses a successful response with WeatherKit attribution", async () => {
    setWeatherKitEnv();
    try {
      const fetchMock = vi.fn().mockResolvedValue(new Response(RESPONSE, { status: 200 }));
      const result = await loadForecast(locationById("london"), fetchMock);
      expect(result.status).toBe("ok");
      expect(result.hours).toHaveLength(2);
      expect(result.attributionUrl).toBe(WEATHERKIT_ATTRIBUTION_URL);
      expect(result.note).toBe(WEATHERKIT_FORECAST_NOTE);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(init.headers).toMatchObject({
        Authorization: expect.stringMatching(/^Bearer /),
      });
    } finally {
      clearWeatherKitEnv();
    }
  });

  it("returns unavailable with fallback on provider failure", async () => {
    setWeatherKitEnv();
    try {
      const result = await loadForecast(
        locationById("london"),
        vi.fn().mockResolvedValue(new Response("", { status: 500 })),
      );
      expect(result.status).toBe("unavailable");
      expect(result.fallbackUrl).toContain("metoffice.gov.uk");
    } finally {
      clearWeatherKitEnv();
    }
  });

  it("returns unavailable when the response has no hours", async () => {
    setWeatherKitEnv();
    try {
      const result = await loadForecast(
        locationById("london"),
        vi.fn().mockResolvedValue(new Response("{}", { status: 200 })),
      );
      expect(result.status).toBe("unavailable");
    } finally {
      clearWeatherKitEnv();
    }
  });
});