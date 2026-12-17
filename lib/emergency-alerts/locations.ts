/*
 * Coarse, selectable UK locations for the dashboard.
 *
 * Deliberately coarse: coordinates are rounded to one decimal place (a grid of
 * ~11 km squares), so no household address or precise location is ever sent to
 * a data provider. Picking an area is manual and opt-in — nothing is geolocated.
 *
 * Each area maps to a Met Office warnings region (the region RSS feed) and a
 * UK nation (for the flood sources). The `nation` field also drives which
 * official flood service we point at for that area.
 */

export type UkNation = "England" | "Scotland" | "Wales" | "Northern Ireland";

export type UkLocation = {
  id: string;
  label: string;
  /** Met Office warnings region code (see Met Office "RSS feeds" guide). */
  metOfficeRegion: string;
  nation: UkNation;
  /** Rounded to one decimal place. */
  latitude: number;
  longitude: number;
};

export const UK_LOCATIONS: readonly UkLocation[] = [
  { id: "london", label: "London", metOfficeRegion: "se", nation: "England", latitude: 51.5, longitude: -0.1 },
  { id: "surrey", label: "Surrey (Ashtead / Leatherhead)", metOfficeRegion: "se", nation: "England", latitude: 51.3, longitude: -0.3 },
  { id: "bristol", label: "Bristol", metOfficeRegion: "sw", nation: "England", latitude: 51.5, longitude: -2.6 },
  { id: "plymouth", label: "Plymouth", metOfficeRegion: "sw", nation: "England", latitude: 50.4, longitude: -4.1 },
  { id: "birmingham", label: "Birmingham", metOfficeRegion: "wm", nation: "England", latitude: 52.5, longitude: -1.9 },
  { id: "nottingham", label: "East Midlands (Nottingham)", metOfficeRegion: "em", nation: "England", latitude: 52.9, longitude: -1.2 },
  { id: "norwich", label: "Norwich", metOfficeRegion: "ee", nation: "England", latitude: 52.6, longitude: 1.3 },
  { id: "manchester", label: "Manchester", metOfficeRegion: "nw", nation: "England", latitude: 53.5, longitude: -2.2 },
  { id: "leeds", label: "Leeds", metOfficeRegion: "yh", nation: "England", latitude: 53.8, longitude: -1.5 },
  { id: "newcastle", label: "Newcastle", metOfficeRegion: "ne", nation: "England", latitude: 55.0, longitude: -1.6 },
  { id: "cardiff", label: "Cardiff", metOfficeRegion: "wl", nation: "Wales", latitude: 51.5, longitude: -3.2 },
  { id: "edinburgh", label: "Edinburgh", metOfficeRegion: "dg", nation: "Scotland", latitude: 55.9, longitude: -3.2 },
  { id: "glasgow", label: "Glasgow", metOfficeRegion: "st", nation: "Scotland", latitude: 55.9, longitude: -4.3 },
  { id: "dundee", label: "Central, Tayside & Fife (Dundee)", metOfficeRegion: "ta", nation: "Scotland", latitude: 56.5, longitude: -3.0 },
  { id: "aberdeen", label: "Grampian (Aberdeen)", metOfficeRegion: "gr", nation: "Scotland", latitude: 57.1, longitude: -2.1 },
  { id: "inverness", label: "Highlands & Eilean Siar (Inverness)", metOfficeRegion: "he", nation: "Scotland", latitude: 57.5, longitude: -4.2 },
  { id: "orkney", label: "Orkney & Shetland", metOfficeRegion: "os", nation: "Scotland", latitude: 59.0, longitude: -3.0 },
  { id: "belfast", label: "Belfast", metOfficeRegion: "ni", nation: "Northern Ireland", latitude: 54.6, longitude: -5.9 },
] as const;

export const DEFAULT_LOCATION_ID = "london";

/** Case-insensitive lookup; unknown ids fall back to the default. */
export function locationById(id: string | null | undefined): UkLocation {
  const wanted = (id ?? "").trim().toLowerCase();
  const found = UK_LOCATIONS.find((loc) => loc.id === wanted);
  return found ?? UK_LOCATIONS.find((loc) => loc.id === DEFAULT_LOCATION_ID)!;
}

/**
 * Case-insensitive lookup that returns `null` for unknown ids — no silent
 * fallback. API routes use this so an unknown area is rejected rather than
 * quietly served as London.
 */
export function locationByIdStrict(id: string | null | undefined): UkLocation | null {
  const wanted = (id ?? "").trim().toLowerCase();
  return UK_LOCATIONS.find((loc) => loc.id === wanted) ?? null;
}
