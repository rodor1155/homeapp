import { describe, expect, it } from "vitest";
import {
  dominantKind,
  summariseForecast,
  weatherKind,
  weatherKindLabel,
} from "@/lib/emergency-alerts/forecast-display";
import type { ForecastHour } from "@/lib/emergency-alerts/types";

const hours: ForecastHour[] = [
  {
    time: "2026-12-17T00:00",
    temperatureC: 2,
    precipitationProbability: 0,
    precipitationMm: 0,
    windSpeedKmh: 5,
    windGustsKmh: 8,
    weatherCode: 0,
  },
  {
    time: "2026-12-17T12:00",
    temperatureC: 8,
    precipitationProbability: 40,
    precipitationMm: 0.1,
    windSpeedKmh: 12,
    windGustsKmh: 22,
    weatherCode: 61,
  },
  {
    time: "2026-12-18T00:00",
    temperatureC: -1,
    precipitationProbability: 80,
    precipitationMm: 2,
    windSpeedKmh: 8,
    windGustsKmh: 15,
    weatherCode: 71,
  },
];

describe("weatherKind", () => {
  it("buckets WMO codes", () => {
    expect(weatherKind(0)).toBe("clear");
    expect(weatherKind(2)).toBe("partly");
    expect(weatherKind(45)).toBe("fog");
    expect(weatherKind(61)).toBe("rain");
    expect(weatherKind(71)).toBe("snow");
    expect(weatherKind(95)).toBe("thunder");
    expect(weatherKind(null)).toBe("unknown");
  });
});

describe("summariseForecast", () => {
  it("groups into day buckets with min/max and dominant weather", () => {
    const days = summariseForecast(hours);
    expect(days).toHaveLength(2);
    expect(days[0].day).toBe("2026-12-17");
    expect(days[0].minC).toBe(2);
    expect(days[0].maxC).toBe(8);
    expect(days[0].kind).toBe("rain"); // rain beats clear
    expect(days[1].kind).toBe("snow");
    expect(days[1].maxRainProbability).toBe(80);
  });
});

describe("weatherKindLabel", () => {
  it("labels kinds and unknown", () => {
    expect(weatherKindLabel("rain")).toBe("Rain");
    expect(weatherKindLabel("unknown")).toBe("—");
  });
});

describe("dominantKind", () => {
  it("picks the most weathery kind", () => {
    expect(dominantKind(["clear", "rain", "partly"])).toBe("rain");
    expect(dominantKind(["clear", "clear"])).toBe("clear");
  });
});
