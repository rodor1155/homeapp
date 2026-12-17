# Major incidents — coverage, gaps and licences

The `/emergency/incidents` dashboard is a calm, source-backed situational view of
significant worldwide hazards. It is **not** an alert system and never tells a
household to act: local warnings live in the sibling `/emergency/alerts` feature,
and the household plan lives under `/emergency`.

## What it ingests

Two public agencies, both fetched server-side (never from the browser) behind
`GET /api/emergency/incidents`:

| Source | Feed | Licence / reuse |
| --- | --- | --- |
| USGS Earthquake Hazards Program | `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_week.geojson` | US federal government work — public domain |
| NASA EONET | `https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=60` | NASA — public domain |

Both are read as data only, with a hard byte cap, a 10-second deadline, redirects
disabled, and a trusted-host allowlist for every outbound link. Failures are
caught per source and surfaced as "up to date / nothing reported / unavailable"
rather than breaking the page; a total failure returns a calm "unavailable"
state and is retried fresh on the next request.

## What it deliberately does not do

- **No vulnerability, exploit or offensive feeds** (CISA KEV, NVD, exploit
  databases). The feature is for household awareness, not security operations.
- **No publisher articles, proxies or embedded trackers.** Only `https` links on
  `.gov`, `.mil`, `.int`, `.edu` and a short list of named agencies/organisations
  ever become clickable; everything else is dropped at ingest.
- **No inferred warnings.** The UI repeats facts (magnitude, wind speed, a
  USGS tsunami flag) and always points to official local guidance.

## Gaps (known, and accepted)

- **Infrastructure, IT outages, cyber incidents and AI disruptions** are not
  automatically ingested. There is no public agency feed for these with clean
  commercial-reuse terms that would not pull in publisher content or security
  feeds. They are represented by a clearly-labelled "Official references"
  panel of manually curated links (power, rail, water, NCSC, GDACS) — not live
  data. If a suitable public feed appears, it can be added behind the same
  `fetchJsonLimited` + allowlist path.
- **Region classification is approximate.** It prefers country/place names from
  the source text and falls back to a coarse bounding box; ambiguous events are
  honestly labelled "Unknown region". This is a filter aid, not geography.
- **Earthquake de-duplication** relies on time + distance proximity (6 hours,
  300 km). Events on the edge of those bounds could occasionally double-count;
  this is bounded and harmless for a summary view.
- **Server cache is in-process** (10 minutes), fine for a single Node instance.
  On serverless it may briefly re-fetch; both providers are free and un-metered.

## State and privacy

Follows, bookmarks, mutes, read flags, private notes and the keyword watchlist
are stored in `window.localStorage`, scoped by household **and** signed-in user,
and never leave the device. Notes are private: excluded from both export formats
by default, included only when the user ticks "include my private notes".

## Tests

Offline fixtures in `tests/emergency-incidents/fixtures/` drive the normalisation,
de-duplication, grouping, link-safety, store-isolation, export and route tests.
No test reaches the network.

## Reference

The interaction model (grouped top issues, searchable evidence with dates,
regional filter, personal watchlist, follow/mute/read/bookmark/note state, and
notes-opt-in export) is adapted from the *Global Threat Desk* watch-desk concept,
re-implemented from scratch for Hearth's design system; no third-party code or
assets were copied. USGS and NASA data are public domain and are attributed
inline on the page.
