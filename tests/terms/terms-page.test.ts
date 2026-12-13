import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function source(path: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../${path}`, import.meta.url)),
    "utf8"
  )
    .replace(/\s+/g, " ")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"');
}

describe("/terms page", () => {
  const page = source("app/terms/page.tsx");

  it("exists with UK consumer and billing disclosures", () => {
    expect(page).toContain("Terms of service");
    expect(page).toContain("Rodor Technologies");
    expect(page).toContain("Hearth Home");
    expect(page).toContain("Stripe");
    expect(page).toContain("App Store");
    expect(page).toContain("automatically");
    expect(page).toContain('href="/privacy"');
  });

  it("legacy /legal/terms redirects to /terms", () => {
    const redirect = source("app/legal/terms/page.tsx");
    expect(redirect).toContain('permanentRedirect("/terms")');
  });
});

describe("public legal routes (proxy)", () => {
  const proxy = source("proxy.ts");

  it("does not require auth for /terms or /legal/terms", () => {
    const match = proxy.match(
      /const PROTECTED_PREFIXES = \[([\s\S]*?)\];/
    );
    expect(match).not.toBeNull();
    const block = match![1];
    for (const path of ["/terms", "/legal", "/privacy", "/account-deletion"]) {
      expect(block).not.toContain(`"${path}"`);
    }
  });
});