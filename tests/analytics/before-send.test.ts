import { describe, expect, it } from "vitest";
import {
  hearthAnalyticsBeforeSend,
  redactSecretTokenPathsInUrl,
  urlStillExposesSecretToken,
} from "@/lib/analytics-before-send";

describe("redactSecretTokenPathsInUrl", () => {
  it("redacts kid-view tokens in absolute URLs", () => {
    const raw =
      "https://hearth.example/kid/YWJjZGVmZ2hpams?v=1#section";
    expect(redactSecretTokenPathsInUrl(raw)).toBe(
      "https://hearth.example/kid/[token]?v=1#section",
    );
  });

  it("redacts join-invite tokens in relative paths", () => {
    expect(redactSecretTokenPathsInUrl("/join/secret-token-here")).toBe(
      "/join/[token]",
    );
  });

  it("redacts household ICS subscribe tokens", () => {
    const raw =
      "https://hearth.example/api/ics/YWJjZGVmZ2hpams.ics?v=1#tail";
    expect(redactSecretTokenPathsInUrl(raw)).toBe(
      "https://hearth.example/api/ics/[token]?v=1#tail",
    );
    expect(redactSecretTokenPathsInUrl("/api/ics/feed-token.ics")).toBe(
      "/api/ics/[token]",
    );
  });

  it("leaves ordinary routes unchanged", () => {
    const urls = [
      "/dashboard",
      "https://hearth.example/family?person=1",
      "/sign-in?next=%2Fjoin%2Fshould-not-touch-query",
      "/api/home-map?style=light",
    ];
    for (const url of urls) {
      expect(redactSecretTokenPathsInUrl(url)).toBe(url);
    }
  });
});

describe("urlStillExposesSecretToken", () => {
  it("detects raw token segments", () => {
    expect(urlStillExposesSecretToken("/kid/real-token")).toBe(true);
    expect(urlStillExposesSecretToken("/api/ics/real-feed-token")).toBe(true);
    expect(urlStillExposesSecretToken("/join/[token]")).toBe(false);
    expect(urlStillExposesSecretToken("/api/ics/[token]")).toBe(false);
  });
});

describe("hearthAnalyticsBeforeSend", () => {
  it("redacts pageview events on tokenized routes", () => {
    const event = {
      type: "pageview" as const,
      url: "https://hearth.example/join/abc123",
    };
    expect(hearthAnalyticsBeforeSend(event)).toEqual({
      type: "pageview",
      url: "https://hearth.example/join/[token]",
    });
  });

  it("passes through safe pageviews unchanged", () => {
    const event = {
      type: "pageview" as const,
      url: "https://hearth.example/calendar",
    };
    expect(hearthAnalyticsBeforeSend(event)).toBe(event);
  });

  it("redacts custom events on join routes", () => {
    expect(
      hearthAnalyticsBeforeSend({
        type: "event",
        url: "/join/my-invite-token",
      }),
    ).toEqual({ type: "event", url: "/join/[token]" });
  });

  it("excludes events when the post-redaction url is still sensitive", () => {
    const leaky = "/kid/not-yet-redacted";
    expect(urlStillExposesSecretToken(leaky)).toBe(true);
    expect(hearthAnalyticsBeforeSend({ type: "pageview", url: leaky })).toEqual({
      type: "pageview",
      url: "/kid/[token]",
    });
    expect(urlStillExposesSecretToken("/kid/[token]")).toBe(false);
    expect(
      hearthAnalyticsBeforeSend({ type: "pageview", url: "/kid/[token]" }),
    ).toEqual({ type: "pageview", url: "/kid/[token]" });
  });
});