/*
 * Hearth — UK contacts directory (water providers).
 *
 * A small, static directory of UK water companies and their published customer
 * contact details, for when the taps stop or you need to report a water
 * emergency. Kept device-local: no calls are made from the app, the numbers are
 * shown for you to dial.
 *
 * Your water *supply* company and your *sewerage* company can be different
 * businesses, so this directory deliberately does not guess which company
 * serves you. Use the official supplier finder (water.org.uk) to confirm yours.
 *
 * Only helplines we could verify against an official provider page are shown as
 * numbers. Every other company links to its official site instead, and the
 * directory always links to the official finder and Ofwat contacts — so nobody
 * is given an unverified phone number.
 */

export type WaterProvider = {
  id: string;
  name: string;
  /** Verified published helpline, or null when we link to the official site
   *  instead of showing an unverified number. */
  phone: string | null;
  /** What the helpline is for (only present when a phone number is shown). */
  phoneLabel?: string;
  /** Official site (full https URL, linked in-app and printed in exports). */
  website: string;
  /** Where the provider operates. */
  region: string;
};

/** Official "find your supplier" tool (England & Wales). */
export const WATER_SUPPLIER_FINDER_URL =
  "https://water.org.uk/customers/find-your-supplier";

/** Ofwat's list of water company contact details. */
export const OFWAT_CONTACT_URL =
  "https://www.ofwat.gov.uk/households/your-water-company/contact-companies/";

export const NI_WATER_PROVIDER: WaterProvider = {
  id: "ni-water",
  name: "Northern Ireland Water",
  phone: "03457 440088",
  phoneLabel: "No water / low pressure",
  website: "https://www.niwater.com/need-our-help/i-have-no-water-or-low-pressure/",
  region: "Northern Ireland",
};

export const ENGLAND_WALES_WATER_PROVIDERS: readonly WaterProvider[] = [
  {
    id: "thames",
    name: "Thames Water",
    phone: "0800 316 9800",
    phoneLabel: "Sewer flooding",
    website:
      "https://www.thameswater.co.uk/contact-us/drains-and-sewers/sewage-and-wastewater-flooding",
    region: "London and the Thames Valley",
  },
  {
    id: "severn-trent",
    name: "Severn Trent Water",
    phone: "0800 783 4444",
    phoneLabel: "Customer helpline",
    website: "https://www.stwater.co.uk/help-and-contact/customer-information/",
    region: "Midlands and mid-Wales",
  },
  {
    id: "ses-water",
    name: "SES Water",
    phone: "01737 772 000",
    phoneLabel: "No supply / water quality",
    website: "https://www.seswater.co.uk/contact-us/operations",
    region: "Surrey and neighbouring areas",
  },
  {
    id: "united-utilities",
    name: "United Utilities",
    phone: null,
    website: "https://www.unitedutilities.com",
    region: "North West England",
  },
  {
    id: "yorkshire",
    name: "Yorkshire Water",
    phone: null,
    website: "https://www.yorkshirewater.com",
    region: "Yorkshire",
  },
  {
    id: "anglian",
    name: "Anglian Water",
    phone: null,
    website: "https://www.anglianwater.co.uk",
    region: "East of England",
  },
  {
    id: "northumbrian",
    name: "Northumbrian Water",
    phone: null,
    website: "https://www.nwl.co.uk",
    region: "North East England",
  },
  {
    id: "southern",
    name: "Southern Water",
    phone: null,
    website: "https://www.southernwater.co.uk",
    region: "South East England",
  },
  {
    id: "south-west",
    name: "South West Water",
    phone: null,
    website: "https://www.southwestwater.co.uk",
    region: "Devon and Cornwall",
  },
  {
    id: "wessex",
    name: "Wessex Water",
    phone: null,
    website: "https://www.wessexwater.co.uk",
    region: "South West England",
  },
  {
    id: "welsh",
    name: "Welsh Water (Dŵr Cymru)",
    phone: null,
    website: "https://www.dwrcymru.com",
    region: "Wales",
  },
];

export const SCOTLAND_WATER_PROVIDER: WaterProvider = {
  id: "scottish-water",
  name: "Scottish Water",
  phone: "0800 077 8778",
  phoneLabel: "Customer helpline",
  website: "https://www.scottishwater.co.uk/",
  region: "Scotland",
};

/**
 * Water providers grouped by nation. Northern Ireland is handled separately
 * from England & Wales, matching how the water industry is organised in the UK.
 */
export const WATER_PROVIDERS_BY_NATION: {
  id: "englandWales" | "scotland" | "northernIreland";
  label: string;
  providers: readonly WaterProvider[];
}[] = [
  { id: "englandWales", label: "England & Wales", providers: ENGLAND_WALES_WATER_PROVIDERS },
  { id: "scotland", label: "Scotland", providers: [SCOTLAND_WATER_PROVIDER] },
  { id: "northernIreland", label: "Northern Ireland", providers: [NI_WATER_PROVIDER] },
];

export const ALL_WATER_PROVIDERS: readonly WaterProvider[] = [
  ...ENGLAND_WALES_WATER_PROVIDERS,
  SCOTLAND_WATER_PROVIDER,
  NI_WATER_PROVIDER,
];

/** Flat, printable listing of the directory, with source URLs printed. */
export function waterDirectoryText(): string {
  return WATER_PROVIDERS_BY_NATION.map((nation) => {
    const lines = nation.providers.map((p) => {
      const phone = p.phone
        ? ` — ${p.phone}${p.phoneLabel ? ` (${p.phoneLabel})` : ""}`
        : "";
      return `${p.name}${phone} — ${p.website}`;
    });
    return `${nation.label}\n${lines.join("\n")}`;
  })
    .join("\n\n")
    .concat(
      `\n\nFind your supplier: ${WATER_SUPPLIER_FINDER_URL}\n` +
        `Ofwat water company contacts: ${OFWAT_CONTACT_URL}`,
    );
}
