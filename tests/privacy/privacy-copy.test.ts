import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/* Static checks on user-facing privacy copy. They read the source files as
 * text, so they need no database, network or rendering. */

function source(path: string): string {
  return readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), "utf8")
    // JSX wraps long copy over several lines; compare it as running text.
    .replace(/\s+/g, " ")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"');
}

describe("Add to the house sheet copy", () => {
  const sheet = source("components/AddToHouseSheet.tsx");

  it("no longer claims nothing is uploaded to Hearth's servers", () => {
    expect(sheet).not.toMatch(/nothing is uploaded/i);
  });

  it("says the MOT lookup sends the registration via Hearth's server to the DVSA", () => {
    expect(sheet).toContain(
      "an MOT lookup sends the registration, via Hearth's server, to the DVSA."
    );
    expect(sheet).toContain("Look up sends the registration, via Hearth's server, to the DVSA.");
  });
});

describe("privacy policy third parties", () => {
  const page = source("app/privacy/page.tsx");

  it("names DVSA and what it receives", () => {
    expect(page).toContain("<strong>DVSA (MOT History API)</strong> — receives the vehicle registration");
  });

  it("names Ideal Postcodes and what it receives", () => {
    expect(page).toContain("<strong>Ideal Postcodes</strong> — receives the postcode");
  });

  it("names postcodes.io, which the home map and address fallback call", () => {
    expect(page).toContain("<strong>postcodes.io</strong> — receives your home's postcode");
  });

  it("names OpenStreetMap for Home map tiles", () => {
    expect(page).toContain("<strong>OpenStreetMap</strong>");
  });
});

describe("privacy policy feature disclosures (Muse H11)", () => {
  const page = source("app/privacy/page.tsx");

  it("shows the current last-updated date", () => {
    expect(page).toContain('const LAST_UPDATED = "13 December 2026"');
  });

  it("describes Vercel Web Analytics and URL redaction", () => {
    expect(page).toMatch(/Vercel Web Analytics/i);
    expect(page).toMatch(/redact secret URL/i);
    expect(page).toMatch(/no advertising or third-party tracking cookies/i);
  });

  it("does not claim we run no analytics tooling while Vercel Analytics is mounted", () => {
    expect(page).not.toMatch(/do not currently run separate crash or analytics tooling/i);
    const layout = source("app/layout.tsx");
    expect(layout).toContain("HearthAnalytics");
  });

  it("covers sign-in methods including Sign in with Apple", () => {
    expect(page).toMatch(/magic link/i);
    expect(page).toMatch(/Continue with Google/i);
    expect(page).toMatch(/Sign in with Apple/i);
  });

  it("covers Ask Home, ledger, house facts, and teen role", () => {
    expect(page).toMatch(/Ask Home/i);
    expect(page).toMatch(/IOU ledger/i);
    expect(page).toMatch(/house facts/i);
    expect(page).toMatch(/teen/i);
  });

  it("covers push notifications and APNs device tokens", () => {
    expect(page).toMatch(/APNs/i);
    expect(page).toMatch(/device token/i);
    expect(page).toMatch(/Push Notification/i);
  });

  it("covers kid-view links and on-device documents", () => {
    expect(page).toMatch(/Kid view links/i);
    expect(page).toMatch(/not uploaded to Rodor's servers/i);
  });

  it("covers household life features stored on Rodor servers", () => {
    expect(page).toMatch(/Guest pack/i);
    expect(page).toMatch(/who's where/i);
    expect(page).toMatch(/meal plans/i);
    expect(page).toMatch(/routines/i);
  });
});

describe("no false on-device claims for the server lookups", () => {
  const files = [
    "components/AddToHouseSheet.tsx",
    "app/privacy/page.tsx",
    "app/account-deletion/page.tsx",
    "lib/hearth-vault-renewals.ts",
  ];

  it.each(files)("%s makes no blanket 'nothing leaves the device' claim", (file) => {
    const text = source(file);
    expect(text).not.toMatch(/nothing (ever )?leaves (your|this) (device|phone|iphone)/i);
    expect(text).not.toMatch(/nothing is uploaded/i);
  });
});

describe("postal address", () => {
  const page = source("app/privacy/page.tsx");

  it("shows the postal/contact address on the privacy page", () => {
    expect(page).toContain("Postal and contact address: Suite 861, 80A Ruskin Ave, Welling DA16 3QQ.");
  });

  it("does not call it a registered office or add 'Ltd'", () => {
    expect(page).not.toMatch(/registered office/i);
    expect(page).not.toMatch(/\bLtd\b|\bLimited\b/);
  });

  it("has no previous home address anywhere in the legal pages", () => {
    for (const file of [
      "app/privacy/page.tsx",
      "app/account-deletion/page.tsx",
      "app/account-deleted/page.tsx",
    ]) {
      expect(source(file)).not.toMatch(/craddocks|KT21|ashtead/i);
    }
  });
});