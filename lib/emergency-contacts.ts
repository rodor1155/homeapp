/*
 * Hearth — UK contacts directory (water providers).
 *
 * A small, static directory of UK water companies and their published customer
 * helplines, for when the taps stop or you need to report a water emergency.
 * Kept device-local: no calls are made from the app, the numbers are shown for
 * you to dial.
 *
 * Numbers are the providers' published helplines. Always confirm with the
 * provider's own website before relying on one in an emergency — details can
 * change. Northern Ireland is served by a single provider (Northern Ireland
 * Water) and is listed separately from England, Wales and Scotland.
 */

export type WaterProvider = {
  id: string;
  name: string;
  /** Published customer / emergency helpline. */
  phone: string;
  /** Official site (human-readable, for reference — not linked). */
  website: string;
  /** Where the provider operates. */
  region: string;
};

export const NI_WATER_PROVIDER: WaterProvider = {
  id: "ni-water",
  name: "Northern Ireland Water",
  phone: "0345 744 0088",
  website: "niwater.com",
  region: "Northern Ireland",
};

export const ENGLAND_WALES_WATER_PROVIDERS: readonly WaterProvider[] = [
  { id: "thames", name: "Thames Water", phone: "0800 316 9800", website: "thameswater.co.uk", region: "London and the Thames Valley" },
  { id: "severn-trent", name: "Severn Trent Water", phone: "0800 783 4444", website: "severntrent.com", region: "Midlands and mid-Wales" },
  { id: "united-utilities", name: "United Utilities", phone: "0345 672 3723", website: "unitedutilities.com", region: "North West England" },
  { id: "yorkshire", name: "Yorkshire Water", phone: "0345 124 2424", website: "yorkshirewater.com", region: "Yorkshire" },
  { id: "anglian", name: "Anglian Water", phone: "0345 714 5145", website: "anglianwater.co.uk", region: "East of England" },
  { id: "northumbrian", name: "Northumbrian Water", phone: "0345 717 1100", website: "nwl.co.uk", region: "North East England" },
  { id: "southern", name: "Southern Water", phone: "0330 303 0368", website: "southernwater.co.uk", region: "South East England" },
  { id: "south-west", name: "South West Water", phone: "0344 346 2020", website: "southwestwater.co.uk", region: "Devon and Cornwall" },
  { id: "wessex", name: "Wessex Water", phone: "0345 600 4600", website: "wessexwater.co.uk", region: "South West England" },
  { id: "welsh", name: "Welsh Water (Dŵr Cymru)", phone: "0800 052 0130", website: "dwrcymru.com", region: "Wales" },
];

export const SCOTLAND_WATER_PROVIDER: WaterProvider = {
  id: "scottish-water",
  name: "Scottish Water",
  phone: "0800 077 8778",
  website: "scottishwater.co.uk",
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

/** Flat, printable listing of the directory. */
export function waterDirectoryText(): string {
  return WATER_PROVIDERS_BY_NATION.map((nation) => {
    const lines = nation.providers.map(
      (p) => `${p.name} — ${p.phone} (${p.website})`,
    );
    return `${nation.label}\n${lines.join("\n")}`;
  }).join("\n\n");
}
