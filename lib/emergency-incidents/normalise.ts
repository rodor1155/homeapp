/*
 * Hearth — global major incidents: normalisation, ranking and grouping.
 *
 * Pure and deterministic: every function here takes inputs and returns outputs,
 * with an optional `now` for tests. It is safe to import in Node (server), in
 * the browser (client) and in Vitest, because it never reads the network, the
 * database, cookies, timers beyond `Date.now()` passed in, or the DOM.
 *
 * Design goals, carried over from the reference watch-desk concept but written
 * fresh for Hearth:
 *  - De-duplicate the same event across providers (USGS + EONET both list
 *    large earthquakes).
 *  - Group the survivors into at most six explainable "top issues", each with
 *    its own supporting sources, so the dashboard is a summary — not a link list.
 *  - Keep general noise out: only significant, agency-flagged events survive,
 *    and a hard cap keeps the feed focused on household-relevant hazards.
 */

import type {
  Incident,
  IncidentCategoryId,
  IncidentSource,
  MagnitudeKind,
  RegionId,
  TopIssue,
} from "@/lib/emergency-incidents/types";
import {
  MAX_TOP_ISSUES,
  REGION_LABEL,
} from "@/lib/emergency-incidents/types";

/* ------------------------------------------------------------------ */
/* Raw provider shapes (typed locally — verified against live samples)  */
/* ------------------------------------------------------------------ */

export type UsgsProperties = {
  mag?: number | null;
  place?: string | null;
  time?: number | null;
  updated?: number | null;
  url?: string | null;
  alert?: string | null;
  status?: string | null;
  tsunami?: number | null;
  sig?: number | null;
  title?: string | null;
};

export type UsgsFeature = {
  id?: string;
  properties?: UsgsProperties;
  geometry?: { coordinates?: number[] } | null;
};

export type UsgsResponse = { features?: UsgsFeature[] };

export type EonetCategory = { id?: string; title?: string };
export type EonetSource = { id?: string; url?: string };
export type EonetGeometry = {
  magnitudeValue?: number | null;
  magnitudeUnit?: string;
  date?: string;
  type?: string;
  coordinates?: number[] | null;
};

export type EonetEvent = {
  id?: string;
  title?: string;
  description?: string | null;
  link?: string;
  closed?: string | null;
  categories?: EonetCategory[];
  sources?: EonetSource[];
  geometry?: EonetGeometry[];
};

export type EonetResponse = { events?: EonetEvent[] };

/* ------------------------------------------------------------------ */
/* Link safety                                                         */
/* ------------------------------------------------------------------ */

/* Only authoritative hosts ever become an outbound link. Government, military,
 * intergovernmental and academic domains are allowed, plus a small set of
 * named agencies/organisations. Anything else (publisher articles, proxies,
 * trackers) is dropped so the dashboard never forwards a household to
 * someone else's page or analytics. */
const TRUSTED_HOST_SUFFIXES = [".gov", ".mil", ".int", ".edu"];
const TRUSTED_HOSTS = new Set([
  "gdacs.org",
  "un.org",
  "reliefweb.int",
  "who.int",
  "wmo.int",
  "nasa.gov",
  "noaa.gov",
  "usgs.gov",
]);

const MAX_LINK_LENGTH = 500;

export function sanitiseLink(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (value.length === 0 || value.length > MAX_LINK_LENGTH) return null;
  if (!/^https:\/\//i.test(value)) return null;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  // No embedded credentials, ever.
  if (url.username || url.password) return null;

  const host = url.hostname.toLowerCase();
  const bareHost = host.startsWith("www.") ? host.slice(4) : host;
  if (TRUSTED_HOSTS.has(host) || TRUSTED_HOSTS.has(bareHost)) return url.toString();
  if (TRUSTED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) || bareHost.endsWith(suffix))) {
    return url.toString();
  }
  return null;
}

function dedupeSources(sources: IncidentSource[]): IncidentSource[] {
  const seen = new Set<string>();
  const out: IncidentSource[] = [];
  for (const source of sources) {
    if (seen.has(source.url)) continue;
    seen.add(source.url);
    out.push(source);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

export function clip(value: string | null | undefined, max: number): string {
  if (!value) return "";
  const text = value.trim().replace(/\s+/g, " ");
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/* ------------------------------------------------------------------ */
/* Region classification                                               */
/* ------------------------------------------------------------------ */

/* Keyword-first: USGS place strings ("…of Dingxi, China") and EONET titles
 * usually name a country, which is far more reliable than a bounding box.
 * The box below is a coarse, clearly-approximate fallback for coordinates
 * with no name. "Unknown" is honest when neither gives a signal. */
const REGION_KEYWORDS: Array<{ region: RegionId; words: string[] }> = [
  {
    region: "europe",
    words: [
      "united kingdom", " england", " scotland", " wales", "ireland", "iceland",
      "norway", "sweden", "finland", "denmark", "germany", "france", "spain",
      "portugal", "italy", "greece", "turkey", "poland", "ukraine", "romania",
      "netherlands", "belgium", "switzerland", "austria", "czech", "hungary",
      "croatia", "serbia", "bulgaria", "albania", "cyprus", "azores",
      "canary islands", "crete", "sicily", "aegean", "adriatic", "black sea",
      "balkans", "scandinavia", "finland", "estonia", "latvia", "lithuania",
      "belarus", "moldova", "slovakia", "slovenia", "kosovo", "macedonia",
      "malta", "georgia", "armenia",
    ],
  },
  {
    region: "asia",
    words: [
      "china", "japan", "india", "indonesia", "philippines", "pakistan", "nepal",
      "bangladesh", "myanmar", "thailand", "vietnam", "malaysia", "singapore",
      "sri lanka", "taiwan", "korea", "mongolia", "kazakhstan",
      "afghanistan", "iran", "iraq", "syria", "lebanon", "israel", "jordan",
      "saudi", "yemen", "oman", "uae", "qatar", "kuwait", "tajikistan",
      "kyrgyzstan", "uzbekistan", "turkmenistan", "azerbaijan", "cambodia",
      "laos", "brunei", "timor", "sumatra", "java", "borneo", "sulawesi",
      "himalaya", "arabian sea", "bay of bengal", "sea of japan",
    ],
  },
  {
    region: "americas",
    words: [
      "alaska", "california", "washington", "oregon", "nevada", "hawaii",
      "mexico", "canada", "chile", "argentina", "brazil", "peru", "colombia",
      "venezuela", "ecuador", "bolivia", "paraguay", "uruguay", "guatemala",
      "honduras", "nicaragua", "costa rica", "panama", "el salvador", "cuba",
      "haiti", "dominican", "puerto rico", "jamaica", "bahamas", "barbados",
      "trinidad", "caribbean", "greenland", "idaho", "montana", "wyoming",
      "utah", "arizona", "colorado", "new mexico", "texas", "oklahoma",
      "florida", "georgia", "carolina", "virginia", "maryland", "new york",
      "missouri", "tennessee", "alabama", "mississippi", "arkansas",
      "louisiana", "montana", "dakota", "minnesota", "wisconsin", "michigan",
      "illinois", "indiana", "ohio", "kentucky", "pennsylvania", "ontario",
      "quebec", "british columbia", "alberta", "saskatchewan", "manitoba",
    ],
  },
  {
    region: "africa",
    words: [
      "morocco", "algeria", "tunisia", "libya", "egypt", "nigeria", "kenya",
      "ethiopia", "somalia", "tanzania", "uganda", "rwanda", "burundi",
      "congo", "angola", "zambia", "zimbabwe", "mozambique", "madagascar",
      "south africa", "namibia", "botswana", "ghana", "senegal", "mali",
      "niger", "chad", "sudan", "eritrea", "djibouti", "cameroon",
      "ivory coast", "côte d", "gabon", "liberia", "sierra leone", "benin",
      "togo", "malawi", "mauritania", "burkina", "lesotho", "eswatini",
    ],
  },
  {
    region: "oceania",
    words: [
      "australia", "new zealand", "fiji", "tonga", "samoa", "vanuatu",
      "papua new guinea", "solomon", "new caledonia", "guam", "micronesia",
      "polynesia", "kiribati", "tuvalu", "nauru", "palau", "marshall",
      "cook islands", "niue", "tahiti", "melanesia", "coral sea", "tasman",
    ],
  },
];

/** Coarse fallback for coordinates with no recognisable place name. */
function regionFromCoords(lat: number, lon: number): RegionId {
  // High-north landmass across the Bering to Greenland: North America.
  if (lat >= 60 && lon >= -170 && lon <= -10) return "americas";
  // Far south — effectively nothing habitable; keep it out of every filter.
  if (lat <= -55) return "oceania";
  // Central/south Pacific (cyclones, islands) west of the Americas.
  if (lon <= -140 && lat <= 30) return "oceania";
  // Australia and New Zealand.
  if (lat <= -10 && lon >= 110 && lon <= 180) return "oceania";
  // The Americas (North, Central, South) west of the mid-Atlantic.
  if (lon >= -170 && lon <= -30 && lat >= -60 && lat <= 75) return "americas";
  // Europe (north) and Africa (south) either side of the Mediterranean.
  if (lon >= -30 && lon <= 60) {
    if (lat >= 36 && lat <= 72) return "europe";
    if (lat >= -36 && lat < 36) return "africa";
  }
  // Continental Asia, including Japan and Maritime Southeast Asia.
  if (lon > 60 && lat >= -10 && lat <= 75) return "asia";
  if (lon >= 95 && lat >= -10 && lat <= 30) return "asia";
  return "unknown";
}

export function classifyRegion(
  placeOrTitle: string | null | undefined,
  coords: { lat: number; lon: number } | null,
): RegionId {
  const text = (placeOrTitle ?? "").toLowerCase();
  for (const entry of REGION_KEYWORDS) {
    if (entry.words.some((word) => text.includes(word))) return entry.region;
  }
  if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lon)) {
    return regionFromCoords(coords.lat, coords.lon);
  }
  return "unknown";
}

/* ------------------------------------------------------------------ */
/* Normalisation                                                       */
/* ------------------------------------------------------------------ */

export const CATEGORY_BASE: Record<IncidentCategoryId, number> = {
  earthquake: 0.62,
  volcano: 0.56,
  wildfire: 0.52,
  "severe-storm": 0.5,
  flood: 0.46,
  "other-hazard": 0.38,
};

const EONET_CATEGORY_MAP: Record<string, IncidentCategoryId> = {
  earthquakes: "earthquake",
  volcanoes: "volcano",
  wildfires: "wildfire",
  severeStorms: "severe-storm",
  floods: "flood",
};

function categoryFromEonet(id: string | undefined): IncidentCategoryId {
  return (id && EONET_CATEGORY_MAP[id]) || "other-hazard";
}

type InternalIncident = Incident & { coords: { lat: number; lon: number } | null };
export type IncidentWithCoords = InternalIncident;

function coordsOf(geometry: { coordinates?: number[] | null } | null | undefined) {
  const c = geometry?.coordinates;
  if (Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1])) {
    return { lon: c[0], lat: c[1] };
  }
  return null;
}

function eonetMagnitude(
  geometry: EonetGeometry[] | undefined,
  category: IncidentCategoryId,
): { value: number; kind: MagnitudeKind } | null {
  if (!Array.isArray(geometry)) return null;
  if (category === "severe-storm") {
    let best = 0;
    for (const g of geometry) {
      const unit = (g.magnitudeUnit ?? "").toLowerCase();
      if (unit !== "kts" && unit !== "kt" && unit !== "knots") continue;
      if (typeof g.magnitudeValue === "number" && g.magnitudeValue > best) {
        best = g.magnitudeValue;
      }
    }
    return best > 0 ? { value: best, kind: "wind" } : null;
  }
  if (category === "earthquake") {
    for (const g of geometry) {
      const unit = (g.magnitudeUnit ?? "").toLowerCase();
      if (unit === "magnitude" || unit === "m" || unit === "mw" || unit === "mww") {
        if (typeof g.magnitudeValue === "number") {
          return { value: g.magnitudeValue, kind: "magnitude" };
        }
      }
    }
  }
  return null;
}

function isoFromEpoch(epoch: number | null | undefined): string | null {
  if (typeof epoch !== "number" || !Number.isFinite(epoch) || epoch <= 0) return null;
  const date = new Date(epoch);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** "73 km ENE of Dingxi, China" → "Dingxi, China". */
export function placeFromUsgs(place: string | null | undefined): string {
  const text = clip(place, 160);
  const marker = " of ";
  const idx = text.lastIndexOf(marker);
  return idx >= 0 ? text.slice(idx + marker.length) : text;
}

function usgsSummary(p: UsgsProperties, place: string): string {
  const mag = typeof p.mag === "number" ? p.mag.toFixed(1) : null;
  let text = mag ? `Magnitude ${mag} earthquake near ${place}.` : `Earthquake near ${place}.`;
  if (p.tsunami === 1) text += " The USGS has raised a tsunami flag.";
  return text;
}

export function normaliseUsgs(raw: UsgsResponse): IncidentWithCoords[] {
  const out: IncidentWithCoords[] = [];
  const features = Array.isArray(raw?.features) ? raw.features : [];
  for (const feature of features) {
    const p = feature?.properties ?? {};
    const title = clip(p.title, 160);
    const place = placeFromUsgs(p.place);
    if (!title && !place) continue;
    const occurredAt = isoFromEpoch(p.time) ?? new Date(0).toISOString();
    const updatedAt = isoFromEpoch(p.updated) ?? occurredAt;
    const magnitude = typeof p.mag === "number" ? p.mag : null;
    const sources: IncidentSource[] = [];
    const link = sanitiseLink(p.url);
    if (link) sources.push({ label: "USGS event page", url: link });

    out.push({
      id: `usgs:${feature.id ?? `${p.title ?? place}:${p.time ?? 0}`}`,
      category: "earthquake",
      title: title || `Earthquake near ${place}`,
      place,
      region: classifyRegion(p.place, coordsOf(feature.geometry)),
      magnitude,
      magnitudeKind: magnitude == null ? null : "magnitude",
      occurredAt,
      updatedAt,
      summary: usgsSummary(p, place),
      sources,
      score: 0,
      coords: coordsOf(feature.geometry),
    });
  }
  return scoreAll(out);
}

export function normaliseEonet(raw: EonetResponse): IncidentWithCoords[] {
  const out: IncidentWithCoords[] = [];
  const events = Array.isArray(raw?.events) ? raw.events : [];
  for (const event of events) {
    if (event.closed) continue; // open events only
    const category = categoryFromEonet(event.categories?.[0]?.id);
    const title = clip(event.title, 160);
    if (!title) continue;

    const geometry = Array.isArray(event.geometry) ? event.geometry : [];
    // The last geometry point is the latest known position/time.
    const latest = geometry[geometry.length - 1];
    const occurredAt = latest?.date ?? null;
    const coords = latest ? coordsOf({ coordinates: latest.coordinates }) : null;

    const magnitudeInfo = eonetMagnitude(geometry, category);

    const sources: IncidentSource[] = [];
    const link = sanitiseLink(event.link);
    if (link) sources.push({ label: "NASA EONET event", url: link });
    for (const source of Array.isArray(event.sources) ? event.sources : []) {
      const sourceUrl = sanitiseLink(source.url);
      if (sourceUrl) {
        sources.push({ label: clip(source.id, 60) || "Source", url: sourceUrl });
      }
    }

    const categoryLabel = (event.categories?.[0]?.title ?? category).toLowerCase();
    const summary = clip(
      event.description,
      240,
    ) || `Open ${categoryLabel} event${coords ? " tracked by NASA EONET." : "."}`;

    out.push({
      id: `eonet:${event.id ?? title}`,
      category,
      title,
      place: title,
      region: classifyRegion(title, coords),
      magnitude: magnitudeInfo?.value ?? null,
      magnitudeKind: magnitudeInfo?.kind ?? null,
      occurredAt: occurredAt ?? new Date(0).toISOString(),
      updatedAt: occurredAt ?? new Date(0).toISOString(),
      summary,
      sources,
      score: 0,
      coords,
    });
  }
  return scoreAll(out);
}

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

/** Deterministic significance score. `now` is injected so tests can freeze it. */
export function scoreOf(incident: Incident, now: number): number {
  let score = CATEGORY_BASE[incident.category] ?? 0.38;
  if (incident.magnitude != null) {
    if (incident.magnitudeKind === "magnitude") {
      score += Math.min(incident.magnitude, 9) / 18; // M9 → +0.5
    } else if (incident.magnitudeKind === "wind") {
      score += Math.min(incident.magnitude, 150) / 750; // 150 kt → +0.2
    }
  }
  const ageMs = now - Date.parse(incident.occurredAt);
  if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= 7 * 86_400_000) {
    const ageDays = ageMs / 86_400_000;
    score += 0.08 * (1 - ageDays / 7);
  }
  return Math.max(0, Math.min(1, score));
}

function scoreAll(incidents: InternalIncident[], now = Date.now()): IncidentWithCoords[] {
  return incidents.map((incident) => ({ ...incident, score: scoreOf(incident, now) }));
}

/* ------------------------------------------------------------------ */
/* De-duplication                                                      */
/* ------------------------------------------------------------------ */

function distanceKm(
  a: { lat: number; lon: number } | null,
  b: { lat: number; lon: number } | null,
): number | null {
  if (!a || !b) return null;
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function normalisedTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function isSameEvent(a: InternalIncident, b: InternalIncident): boolean {
  if (a.category !== b.category) return false;
  const windowMs =
    a.category === "earthquake" ? 6 * 3_600_000 : 48 * 3_600_000;
  const timeDiff = Math.abs(Date.parse(a.occurredAt) - Date.parse(b.occurredAt));
  if (Number.isFinite(timeDiff) && timeDiff > windowMs) return false;

  const distance = distanceKm(a.coords, b.coords);
  if (distance != null) {
    const threshold = a.category === "earthquake" ? 300 : 600;
    return distance <= threshold;
  }
  return (
    normalisedTitle(a.title).length > 0 &&
    normalisedTitle(a.title) === normalisedTitle(b.title)
  );
}

function mergeInto(target: InternalIncident, incoming: InternalIncident): void {
  if (incoming.score > target.score) {
    // Keep the richer headline; incoming wins, target's sources follow along.
    const sources = dedupeSources([...incoming.sources, ...target.sources]);
    target.score = incoming.score;
    target.title = incoming.title;
    target.summary = incoming.summary;
    target.place = incoming.place;
    target.region = incoming.region;
    target.magnitude = incoming.magnitude;
    target.magnitudeKind = incoming.magnitudeKind;
    target.occurredAt =
      Date.parse(incoming.occurredAt) < Date.parse(target.occurredAt)
        ? incoming.occurredAt
        : target.occurredAt;
    target.sources = sources;
  } else {
    target.sources = dedupeSources([...target.sources, ...incoming.sources]);
  }
  target.updatedAt =
    Date.parse(incoming.updatedAt) > Date.parse(target.updatedAt)
      ? incoming.updatedAt
      : target.updatedAt;
}

/** De-duplicates the same event across providers, merging supporting sources. */
export function dedupe(incidents: IncidentWithCoords[]): Incident[] {
  const result: InternalIncident[] = [];
  for (const incident of incidents) {
    const existing = result.find((r) => isSameEvent(r, incident));
    if (!existing) {
      result.push({ ...incident, sources: [...incident.sources] });
      continue;
    }
    mergeInto(existing, incident);
  }
  // Drop the internal coords field from the public shape.
  return result.map(toPublic);
}

function toPublic(incident: InternalIncident): Incident {
  return {
    id: incident.id,
    category: incident.category,
    title: incident.title,
    place: incident.place,
    region: incident.region,
    magnitude: incident.magnitude,
    magnitudeKind: incident.magnitudeKind,
    occurredAt: incident.occurredAt,
    updatedAt: incident.updatedAt,
    summary: incident.summary,
    sources: incident.sources,
    score: incident.score,
  };
}

/* ------------------------------------------------------------------ */
/* Top issues                                                          */
/* ------------------------------------------------------------------ */

export function reasonFor(incident: Incident): string {
  switch (incident.category) {
    case "earthquake":
      return incident.magnitude != null
        ? `Magnitude ${incident.magnitude.toFixed(1)}.`
        : "Significant earthquake.";
    case "severe-storm":
      return incident.magnitude != null
        ? `Winds around ${Math.round(incident.magnitude)} kt.`
        : "Active severe storm.";
    case "volcano":
      return "Active volcano.";
    case "wildfire":
      return "Active wildfire.";
    case "flood":
      return "Active flooding.";
    default:
      return "Recent hazard event.";
  }
}

/** Groups de-duplicated incidents into at most `max` explainable top issues. */
export function buildTopIssues(
  incidents: Incident[],
  opts: { max?: number } = {},
): TopIssue[] {
  const max = opts.max ?? MAX_TOP_ISSUES;

  const groups = new Map<string, Incident[]>();
  for (const incident of incidents) {
    const key = `${incident.category}|${incident.region}`;
    const group = groups.get(key);
    if (group) group.push(incident);
    else groups.set(key, [incident]);
  }

  const issues: TopIssue[] = [];
  for (const group of groups.values()) {
    const sorted = [...group].sort(
      (a, b) =>
        b.score - a.score || Date.parse(b.occurredAt) - Date.parse(a.occurredAt),
    );
    const lead = sorted[0];
    const latestAt = sorted.reduce(
      (acc, incident) =>
        Date.parse(incident.updatedAt) > Date.parse(acc) ? incident.updatedAt : acc,
      sorted[0].updatedAt,
    );
    const summary =
      sorted.length > 1
        ? `${lead.title} — and ${sorted.length - 1} more in ${REGION_LABEL[lead.region].toLowerCase()}.`
        : lead.summary;
    issues.push({
      id: `issue:${lead.id}`,
      title: lead.title,
      summary,
      category: lead.category,
      region: lead.region,
      reason: reasonFor(lead),
      score: lead.score,
      latestAt,
      incidentIds: sorted.map((incident) => incident.id),
      sources: dedupeSources(sorted.flatMap((incident) => incident.sources)),
    });
  }

  return issues.sort((a, b) => b.score - a.score).slice(0, max);
}
