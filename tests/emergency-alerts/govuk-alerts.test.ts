import { describe, expect, it, vi } from "vitest";
import {
  liveGovUkAlerts,
  loadGovUkAlerts,
  parseGovUkFeed,
} from "@/lib/emergency-alerts/govuk-alerts";

const FEED = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en-US">
  <title>Emergency Alerts</title>
  <updated>2026-12-17T00:00:02+00:00</updated>
  <entry>
    <id>https://www.gov.uk/alerts/live-flood</id>
    <title>York</title>
    <updated>2026-12-17T09:00:00+00:00</updated>
    <content type="xhtml">
      <div xmlns="http://www.w3.org/1999/xhtml"><div>
        <p>Severe flooding is expected. Move to higher ground.</p>
      </div></div>
    </content>
    <link href="https://www.gov.uk/alerts/live-flood"/>
    <summary>Alert area: York. Sent: 9:00am on Thursday 17 December 2026.</summary>
    <published>2026-12-17T09:00:00+00:00</published>
  </entry>
  <entry>
    <id>https://www.gov.uk/alerts/test-2026</id>
    <title>Operator test</title>
    <updated>2026-12-15T10:00:00+00:00</updated>
    <content type="xhtml">
      <div xmlns="http://www.w3.org/1999/xhtml"><div>
        <p>The UK government is testing Emergency Alerts in Norwich.</p>
      </div></div>
    </content>
    <link href="https://www.gov.uk/alerts/test-2026"/>
    <summary>Alert area: Norwich. Sent: 10:00am on Tuesday 15 December 2026.</summary>
    <published>2026-12-15T10:00:00+00:00</published>
  </entry>
  <entry>
    <id>https://www.gov.uk/alerts/old-test</id>
    <title>East Suffolk</title>
    <updated>2021-05-25T12:00:00+00:00</updated>
    <content type="xhtml">
      <div xmlns="http://www.w3.org/1999/xhtml"><div>
        <p><strong>Stopped sending at 1:20pm</strong></p>
        <p>The UK government is testing Emergency Alerts in East Suffolk.</p>
      </div></div>
    </content>
    <link href="https://www.gov.uk/alerts/old-test"/>
    <summary>Alert area: East Suffolk. Sent: 1:00pm. Stopped: 1:20pm.</summary>
    <published>2021-05-25T13:00:00+01:00</published>
  </entry>
</feed>`;

describe("parseGovUkFeed", () => {
  it("extracts entries with self-closing atom links", () => {
    const entries = parseGovUkFeed(FEED);
    expect(entries).toHaveLength(3);
    expect(entries[0].title).toBe("York");
    expect(entries[0].link).toBe("https://www.gov.uk/alerts/live-flood");
    expect(entries[0].content).toContain("Severe flooding");
  });
});

describe("liveGovUkAlerts", () => {
  it("surfaces live alerts and drops stopped entries", () => {
    const { items, recentTests } = liveGovUkAlerts(FEED);
    expect(items).toHaveLength(1);
    expect(items[0].headline).toBe("York");
    expect(items[0].isTest).toBe(false);
    // The stopped 2021 test and the recent (non-stopped) test are not live.
    expect(recentTests).toBe(1);
  });

  it("keeps a non-stopped test out of the live list and counts it as recent", () => {
    // Only the recent (not stopped) operator test remains.
    const testOnly = FEED.split("</entry>")[1]! + "</entry>";
    const { items, recentTests } = liveGovUkAlerts(
      `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">${testOnly}</feed>`,
      new Date("2026-12-17T12:00:00Z"),
    );
    expect(items).toHaveLength(0);
    expect(recentTests).toBe(1);
  });
});

describe("loadGovUkAlerts", () => {
  it("reports clear with a calm note when nothing is being sent", async () => {
    const empty = FEED.replace(
      /<entry>[\s\S]*?<\/entry>/g,
      "",
    ).replace(/<entry>[\s\S]*?<\/entry>/, "");
    const result = await loadGovUkAlerts(
      vi.fn().mockResolvedValue(new Response(empty, { status: 200 })),
    );
    expect(result.status).toBe("clear");
    expect(result.message).toContain("No emergency alerts are being sent");
  });

  it("reports active when a live alert is in force", async () => {
    const result = await loadGovUkAlerts(
      vi.fn().mockResolvedValue(new Response(FEED, { status: 200 })),
    );
    expect(result.status).toBe("active");
    expect(result.items).toHaveLength(1);
  });

  it("reports unavailable when the feed fails", async () => {
    const result = await loadGovUkAlerts(
      vi.fn().mockResolvedValue(new Response("", { status: 404 })),
    );
    expect(result.status).toBe("unavailable");
    expect(result.fallbackUrl).toContain("current-alerts");
  });

  it("reports unavailable (not clear) on an HTML page", async () => {
    const html = `<!DOCTYPE html><html><body>Not an atom feed</body></html>`;
    const result = await loadGovUkAlerts(
      vi.fn().mockResolvedValue(new Response(html, { status: 200 })),
    );
    expect(result.status).toBe("unavailable");
    expect(result.items).toHaveLength(0);
  });
});
