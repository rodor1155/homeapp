/*
 * Hearth — heating & energy emergency contacts (Great Britain vs Northern Ireland).
 *
 * The verified numbers for reporting a power cut or a gas emergency, kept
 * device-local and shown for the user to dial — the app never calls on their
 * behalf. Included in the offline print/save export so the numbers stay
 * available with no signal, no login and no subscription.
 *
 * Numbers re-verified 17 Dec against the official pages listed as `source`.
 * 105 is the free-to-call national power-cut number for England, Scotland and
 * Wales; Northern Ireland power cuts and gas emergencies go to separate
 * dedicated numbers, so GB and NI are always shown side by side rather than
 * guessed from the household's location.
 */

export type EnergyKind = "electricity" | "gas";

export type EnergyEmergencyContact = {
  id: string;
  /** Human label for what to report and where it applies. */
  label: string;
  kind: EnergyKind;
  nation: "GB" | "NI";
  /** Verified number to dial, formatted for reading. */
  phone: string;
  /** Official page the number was verified against. */
  source: string;
};

/** General power-cut guidance (linked in-app and printed in exports). */
export const POWER_CUT_GUIDANCE_URL =
  "https://www.maldon.gov.uk/info/20093/flooding_and_drainage/9406/power_cuts";

export const ENERGY_EMERGENCY_CONTACTS: readonly EnergyEmergencyContact[] = [
  {
    id: "power-gb",
    kind: "electricity",
    nation: "GB",
    label: "Power cut — report it (Great Britain)",
    phone: "105",
    source: "https://beready.campaign.gov.uk/be-informed-about-hazards/power-cuts/",
  },
  {
    id: "power-ni",
    kind: "electricity",
    nation: "NI",
    label: "Power cut — report it (Northern Ireland)",
    phone: "03457 643643",
    source: "https://beready.campaign.gov.uk/be-informed-about-hazards/power-cuts/",
  },
  {
    id: "gas-gb",
    kind: "gas",
    nation: "GB",
    label: "Gas emergency — smell gas (Great Britain)",
    phone: "0800 111 999",
    source: "https://www.sgn.co.uk/Contact-SGN",
  },
  {
    id: "gas-ni",
    kind: "gas",
    nation: "NI",
    label: "Gas emergency — smell gas (Northern Ireland)",
    phone: "0800 002 001",
    source: "https://www.nidirect.gov.uk/articles/energy-power-supply-and-utilities",
  },
];

/** Digits-only form of a phone number, for `tel:` links. */
export function telDigits(phone: string): string {
  return phone.replace(/[^\d+*#]/g, "");
}

/** Flat, printable listing with source URLs, for the offline export. */
export function energyEmergencyText(): string {
  return ENERGY_EMERGENCY_CONTACTS.map(
    (c) => `${c.label} — ${c.phone} — ${c.source}`,
  ).join("\n");
}
