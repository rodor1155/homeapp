import { describe, expect, it, vi } from "vitest";
import { loadAlerts } from "@/lib/emergency-alerts/sources";
import { locationById } from "@/lib/emergency-alerts/locations";

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>UK</title></channel></rss>`;
const ATOM = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Alerts</title></feed>`;
const FLOOD = JSON.stringify({ items: [] });

describe("loadAlerts", () => {
  it("returns every source and keeps one failure from disabling the rest", async () => {
    // Environment Agency national feed fails; Met Office, GOV.UK and the
    // nearby flood query succeed.
    const fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("flood-monitoring") && url.includes("dist=")) {
        return Promise.resolve(new Response(FLOOD, { status: 200 }));
      }
      if (url.includes("flood-monitoring")) {
        return Promise.resolve(new Response("", { status: 500 }));
      }
      if (url.includes("system/frequency")) {
        return Promise.resolve(new Response(JSON.stringify({ data: [] }), { status: 200 }));
      }
      if (url.includes("feed.atom")) {
        return Promise.resolve(new Response(ATOM, { status: 200 }));
      }
      return Promise.resolve(new Response(RSS, { status: 200 }));
    });

    const payload = await loadAlerts(locationById("london"), fetch);

    expect(payload.areaId).toBe("london");
    expect(payload.sources.map((s) => s.id)).toEqual([
      "met-office",
      "flood-england",
      "flood-nearby",
      "flood-wales",
      "flood-scotland",
      "flood-ni",
      "govuk-alerts",
      "health-heat",
      "health-cold",
      "grid-frequency",
    ]);

    const met = payload.sources.find((s) => s.id === "met-office")!;
    expect(met.status).toBe("clear");

    const flood = payload.sources.find((s) => s.id === "flood-england")!;
    expect(flood.status).toBe("unavailable");

    const nearby = payload.sources.find((s) => s.id === "flood-nearby")!;
    expect(nearby.status).toBe("clear");

    const govuk = payload.sources.find((s) => s.id === "govuk-alerts")!;
    expect(govuk.status).toBe("clear");
  });
});
