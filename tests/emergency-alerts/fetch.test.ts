import { describe, expect, it, vi } from "vitest";
import { assertAllowedUrl, httpGet } from "@/lib/emergency-alerts/fetch";

describe("assertAllowedUrl", () => {
  it("allows the official hosts over https", () => {
    expect(() => assertAllowedUrl("https://www.metoffice.gov.uk/x")).not.toThrow();
    expect(() => assertAllowedUrl("https://environment.data.gov.uk/x")).not.toThrow();
    expect(() => assertAllowedUrl("https://www.gov.uk/x")).not.toThrow();
    expect(() =>
      assertAllowedUrl("https://weatherkit.apple.com/api/v1/weather/en-GB/51.5/-0.1"),
    ).not.toThrow();
    expect(() => assertAllowedUrl("https://data.elexon.co.uk/bmrs/api/v1/system/frequency")).not.toThrow();
  });

  it("rejects unknown hosts, http and malformed urls", () => {
    expect(() => assertAllowedUrl("https://evil.example.com/x")).toThrow("host-not-allowed");
    expect(() => assertAllowedUrl("https://www.metoffice.gov.uk.evil.com/x")).toThrow(
      "host-not-allowed",
    );
    expect(() => assertAllowedUrl("http://www.gov.uk/x")).toThrow("non-https-url");
    expect(() => assertAllowedUrl("not a url")).toThrow("invalid-url");
  });
});

function respond(body: string, status = 200): typeof fetch {
  return vi.fn().mockResolvedValue(new Response(body, { status }));
}

describe("httpGet", () => {
  it("returns the body on 2xx", async () => {
    const result = await httpGet("https://www.gov.uk/feed", {
      fetchImpl: respond("<feed/>"),
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.body).toBe("<feed/>");
  });

  it("reports non-2xx as an error without following the redirect", async () => {
    const result = await httpGet("https://www.gov.uk/feed", {
      fetchImpl: respond("", 302),
    });
    expect(result).toEqual({ ok: false, status: 302, error: "http-error" });
  });

  it("enforces the byte cap", async () => {
    const result = await httpGet("https://www.gov.uk/feed", {
      fetchImpl: respond("x".repeat(2000)),
      maxBytes: 100,
    });
    expect(result).toMatchObject({ ok: false, error: "too-large" });
  });

  it("times out", async () => {
    const never = vi.fn().mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
          );
        }),
    );
    const result = await httpGet("https://www.gov.uk/feed", {
      fetchImpl: never,
      timeoutMs: 10,
    });
    expect(result).toMatchObject({ ok: false, error: "timeout" });
  });
});
