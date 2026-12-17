// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import AlertsClient from "@/app/(app)/emergency/alerts/AlertsClient";
import type { AlertsPayload, ForecastResult } from "@/lib/emergency-alerts/types";

// AlertsClient calls usePaywall() for its "See plans" button, which needs the
// router; stub it so the component can render outside the App Router.
vi.mock("@/components/PlanProvider", () => ({
  usePaywall: () => async () => {},
}));

// jsdom doesn't advertise the act() environment flag, so set it explicitly.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const alertsPayload: AlertsPayload = {
  generatedAt: "2026-12-17T10:00:00Z",
  areaId: "london",
  areaLabel: "London",
  nation: "England",
  sources: [
    {
      id: "met-office",
      label: "Severe weather warnings",
      provider: "Met Office",
      attributionUrl: "https://www.metoffice.gov.uk/",
      status: "active",
      fetchedAt: "2026-12-17T10:00:00Z",
      items: [
        {
          id: "yellow-wind",
          severity: "alert",
          headline: "Yellow warning of wind",
          area: "London & South East England",
          scope: "regional",
          issuedAt: "2026-12-17T09:00:00Z",
          link: "https://www.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings",
        },
      ],
    },
    {
      id: "govuk-alerts",
      label: "Emergency alerts",
      provider: "GOV.UK",
      attributionUrl: "https://www.gov.uk/alerts",
      status: "clear",
      fetchedAt: "2026-12-17T10:00:00Z",
      message: "No emergency alerts are being sent in the UK right now.",
      items: [],
    },
    {
      id: "grid-frequency",
      label: "National grid frequency",
      provider: "Elexon",
      attributionUrl:
        "https://www.elexon.co.uk/bsc/data/balancing-mechanism-reporting-agent/copyright-licence-bmrs-data/",
      attributionNote:
        "Contains BMRS data © Elexon Limited copyright and database right 2026.",
      status: "info",
      fetchedAt: "2026-12-17T10:00:00Z",
      message: "The balance of the national electricity grid.",
      fallbackUrl: "https://bmrs.elexon.co.uk/api-documentation/endpoint/system/frequency",
      items: [],
      metric: {
        currentHz: 50.025,
        observedAt: "2026-12-17T09:59:45Z",
        minHz: 50.018,
        maxHz: 50.025,
        history: [
          { time: "2026-12-17T09:59:00Z", frequencyHz: 50.018 },
          { time: "2026-12-17T09:59:45Z", frequencyHz: 50.025 },
        ],
      },
    },
  ],
};

const forecastPayload: ForecastResult = {
  status: "ok",
  locationId: "london",
  locationLabel: "London",
  fetchedAt: "2026-12-17T10:00:00Z",
  generatedAt: "2026-12-17T10:00:00Z",
  attributionUrl: "https://developer.apple.com/weatherkit/data-source-attribution/",
  note: "Weather data provided by \uF8FFWeather. Use it as a guide, not a guarantee.",
  hours: [
    {
      time: "2026-12-17T09:00",
      temperatureC: 4,
      precipitationProbability: 10,
      precipitationMm: 0,
      windSpeedKmh: 9,
      windGustsKmh: 14,
      weatherCode: 0,
    },
    {
      time: "2026-12-17T10:00",
      temperatureC: 5,
      precipitationProbability: 40,
      precipitationMm: 0.1,
      windSpeedKmh: 11,
      windGustsKmh: 18,
      weatherCode: 61,
    },
  ],
};

function renderClient() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root.render(<AlertsClient householdName="The Test Household" />);
  });
  return host;
}

describe("AlertsClient", () => {
  it("renders the labelled area control and the official-services card", async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/forecast")) {
        return Promise.resolve(new Response(JSON.stringify(forecastPayload), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify(alertsPayload), { status: 200 }));
    });

    const container = renderClient();
    await vi.waitFor(() => {
      expect(container.textContent).toContain("Official services");
    });

    expect(container.querySelector('select[aria-label="Choose your area"]')).toBeTruthy();
    expect(container.textContent).toContain("999");
    expect(container.textContent).toContain("105");
  });

  it("renders a source with its alert and timestamp", async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/forecast")) {
        return Promise.resolve(new Response(JSON.stringify(forecastPayload), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify(alertsPayload), { status: 200 }));
    });

    const container = renderClient();
    await vi.waitFor(() => {
      expect(container.textContent).toContain("Severe weather warnings");
    });
    expect(container.textContent).toContain("Yellow warning of wind");
    expect(container.textContent).toContain("Met Office");
  });

  it("shows a useful failure state with a retry button when both calls fail", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response("", { status: 500 }));

    const container = renderClient();
    await vi.waitFor(() => {
      expect(container.textContent).toContain("couldn't load alerts");
    });
    expect(container.querySelector('button[type="button"]')).toBeTruthy();
    expect(container.textContent).toContain("Try again");
    expect(container.textContent).toContain("999");
  });

  it("shows the upgrade card, keeps official services, and never refetches on 402", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "upgrade", code: "upgrade_required" }), {
        status: 402,
      })
    );
    globalThis.fetch = fetchMock;

    const container = renderClient();
    await vi.waitFor(() => {
      expect(container.textContent).toContain("Live alerts are part of Hearth Household");
    });

    expect(container.textContent).toContain("See plans");
    // Immediate safety guidance stays free and visible.
    expect(container.textContent).toContain("999");
    expect(container.textContent).toContain("105");
    expect(container.textContent).toContain("111");
    expect(container.textContent).toContain("check-for-flooding.service.gov.uk");

    // One fetch per endpoint, and no retry loop after the 402.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("renders the forecast day summary and hourly strip", async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/forecast")) {
        return Promise.resolve(new Response(JSON.stringify(forecastPayload), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify(alertsPayload), { status: 200 }));
    });

    const container = renderClient();
    await vi.waitFor(() => {
      expect(container.querySelector('[aria-label="Hourly forecast"]')).toBeTruthy();
    });
    expect(container.textContent).toContain("London");
    expect(container.textContent).toContain("Weather data provided by");
  });

  it("renders the grid-frequency metric and its required BMRS attribution", async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/forecast")) {
        return Promise.resolve(new Response(JSON.stringify(forecastPayload), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify(alertsPayload), { status: 200 }));
    });

    const container = renderClient();
    await vi.waitFor(() => {
      expect(container.textContent).toContain("National grid frequency");
    });
    expect(container.textContent).toContain("50.025 Hz");
    expect(container.textContent).toContain("Contains BMRS data");
    expect(container.textContent).toContain("Active"); // active warnings are distinguished
  });
});
