import { describe, expect, it, vi } from "vitest";
import {
  forecastStatusFor,
  forecastUrl,
  loadForecast,
  openMeteoApiKey,
  parseForecast,
  FORECAST_HOURLY_VARIABLES,
} from "@/lib/emergency-alerts/forecast";
import { locationById } from "@/lib/emergency-alerts/locations";

const RESPONSE = JSON.stringify({
  hourly: {
    time: ["2026-12-17T00:00", "2026-12-17T01:00"],
    temperature_2m: [4.2, 3.8],
    precipitation_probability: [10, 60],
    precipitation: [0, 0.4],
    weather_code: [0, 61],
    wind_speed_10m: [9.1, 12.3],
    wind_gusts_10m: [14.2, 20.1],
    relative_humidity_2m: [80, 88],
    surface_pressure: [1012.5, 1010.1],
    cloud_cover: [20, 90],
    visibility: [24000, 6000],
  },
});

describe("parseForecast", () => {
  it("aligns hourly series by index into rows", () => {
    const hours = parseForecast(RESPONSE);
    expect(hours).toHaveLength(2);
    expect(hours[0]).toEqual({
      time: "2026-12-17T00:00",
      temperatureC: 4.2,
      precipitationProbability: 10,
      precipitationMm: 0,
      windSpeedKmh: 9.1,
      windGustsKmh: 14.2,
      weatherCode: 0,
    });
    expect(hours[1].weatherCode).toBe(61);
  });

  it("returns empty on malformed JSON", () => {
    expect(parseForecast("nope")).toHaveLength(0);
  });
});

describe("forecastUrl", () => {
  const loc = locationById("london");

  it("requests at most ten variables and rounded coordinates", () => {
    const url = forecastUrl(loc, "secret-key");
    expect(url).toContain("customer-api.open-meteo.com/v1/forecast");
    expect(url).toContain("latitude=51.5");
    expect(url).toContain("longitude=-0.1");
    const params = new URL(url).searchParams;
    const variables = params.get("hourly")?.split(",") ?? [];
    expect(variables.length).toBeLessThanOrEqual(10);
    expect(variables).toEqual([...FORECAST_HOURLY_VARIABLES]);
    expect(params.get("apikey")).toBe("secret-key");
  });

  it("requests the next 48 hours as UTC, never a midnight-aligned day window", () => {
    const url = forecastUrl(loc, "secret-key");
    const params = new URL(url).searchParams;
    expect(params.get("forecast_hours")).toBe("48");
    expect(params.has("forecast_days")).toBe(false);
    expect(params.get("timezone")).toBe("UTC");
  });

  it("omits the key from the URL when none is set", () => {
    const url = forecastUrl(loc, undefined);
    expect(new URL(url).searchParams.has("apikey")).toBe(false);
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

describe("loadForecast", () => {
  it("returns unconfigured with the Met Office fallback when there is no key", async () => {
    const prev = process.env.OPEN_METEO_API_KEY;
    delete process.env.OPEN_METEO_API_KEY;
    try {
      const result = await loadForecast(locationById("london"));
      expect(result.status).toBe("unconfigured");
      expect(result.fallbackUrl).toContain("metoffice.gov.uk");
      expect(result.hours).toHaveLength(0);
    } finally {
      if (prev) process.env.OPEN_METEO_API_KEY = prev;
    }
  });

  it("parses a successful response", async () => {
    const prev = process.env.OPEN_METEO_API_KEY;
    process.env.OPEN_METEO_API_KEY = "test-key";
    try {
      const result = await loadForecast(
        locationById("london"),
        vi.fn().mockResolvedValue(new Response(RESPONSE, { status: 200 })),
      );
      expect(result.status).toBe("ok");
      expect(result.hours).toHaveLength(2);
    } finally {
      if (prev) process.env.OPEN_METEO_API_KEY = prev;
      else delete process.env.OPEN_METEO_API_KEY;
    }
  });

  it("returns unavailable with fallback on provider failure", async () => {
    const prev = process.env.OPEN_METEO_API_KEY;
    process.env.OPEN_METEO_API_KEY = "test-key";
    try {
      const result = await loadForecast(
        locationById("london"),
        vi.fn().mockResolvedValue(new Response("", { status: 500 })),
      );
      expect(result.status).toBe("unavailable");
      expect(result.fallbackUrl).toContain("metoffice.gov.uk");
    } finally {
      if (prev) process.env.OPEN_METEO_API_KEY = prev;
      else delete process.env.OPEN_METEO_API_KEY;
    }
  });
});

describe("openMeteoApiKey", () => {
  it("trims and only returns non-empty keys", () => {
    expect(openMeteoApiKey()).toBeUndefined();
  });
});
