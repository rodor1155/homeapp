# Major incidents — coverage, gaps and licences

The `/emergency/incidents` dashboard is a calm, source-backed situational view of
significant worldwide hazards and (regional) UK power outages. It is **not** an
alert system and never tells a household to act: local warnings live in the
sibling `/emergency/alerts` feature, and the household plan lives under
`/emergency`.

## What it ingests

Three public sources, all fetched server-side (never from the browser) behind
`GET /api/emergency/incidents`:

| Source | Feed | Licence / reuse |
| --- | --- | --- |
| USGS Earthquake Hazards Program | `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_week.geojson` | US federal government work — public domain |
| NASA EONET | `https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=60` | NASA — public domain |
| UK Power Networks National Energy Outage | `https://ukpowernetworks.opendatasoft.com/api/explore/v2.1/catalog/datasets/ukpn-national-energy-outage/records` | **CC BY 4.0** (confirmed from the dataset metadata, `metas.default.license`) |

All three are read as data only, with a hard byte cap, a 10-second deadline,
redirects disabled, and a trusted-host allowlist for every outbound link.
Failures are caught per source and surfaced as "up to date / nothing reported /
unavailable" rather than breaking the page; a total failure returns a calm
"unavailable" state and is retried fresh on the next request.

### Power outages (UK Power Networks)

- **Keyless** official API, no credentials or API key.
- **Regional coverage only.** UKPN's licence areas are London, the East of
  England and the South East of England. The dashboard labels this explicitly
  and never implies anything about a specific home. Postcodes and geometry are
  **not** fetched (`select` excludes them).
- **Filtered.** Only unplanned (`planned="FALSE"`), currently in-progress
  (`status="In Progress"`) faults with customers off supply
  (`confirmed_off>0`) and no restoration date are shown. The request carries a
  `where` filter for the same rules (server-side reduce), but `normaliseUkpn`
  re-applies every rule and is authoritative — nothing is trusted from the
  remote filter.
- **No inferred "clear".** A fault is shown as restored only when the API
  returns an explicit `date_of_restoration`. Missing, stale or partial data is
  never interpreted as "all clear".
- **Attribution.** "Data: UK Power Networks, under CC BY 4.0", linking the
  source (`https://ukpowernetworks.opendatasoft.com/explore/assets/ukpn-national-energy-outage/`)
  and the licence (`https://creativecommons.org/licenses/by/4.0/`).

## What it deliberately does not do

- **No vulnerability, exploit or offensive feeds** (CISA KEV, NVD, exploit
  databases). The feature is for household awareness, not security operations.
- **No publisher articles, proxies or embedded trackers.** Only `https` links on
  `.gov`, `.mil`, `.int`, `.edu` and a short list of named agencies/organisations
  (including `ukpowernetworks.opendatasoft.com`) ever become clickable; everything
  else is dropped at ingest. The CC BY 4.0 licence is linked as a fixed,
  developer-authored attribution URL.
- **No inferred warnings.** The UI repeats facts (magnitude, wind speed, a
  USGS tsunami flag, a customer-off count) and always points to official local
  guidance.

## Gaps (known, and accepted)

- **Power outages are regional, not household-level.** UKPN covers only its
  three licence areas; other networks (water, rail, telecoms, cyber, AI) are
  still represented by a clearly-labelled "Official references" panel of
  manually curated links — not live data. If a suitable public feed appears, it
  can be added behind the same `fetchJsonLimited` + allowlist path.
- **Region classification is approximate.** It prefers country/place names from
  the source text and falls back to a coarse bounding box; ambiguous events are
  honestly labelled "Unknown region". This is a filter aid, not geography.
- **Earthquake de-duplication** relies on time + distance proximity (6 hours,
  300 km). Events on the edge of those bounds could occasionally double-count;
  this is bounded and harmless for a summary view. De-duplication never merges
  two records from the same provider, so distinct power outages in one licence
  area are kept separate.
- **Server cache is in-process** (10 minutes), fine for a single Node instance.
  On serverless it may briefly re-fetch; all providers are free and un-metered.

## History, state and privacy

Follows, bookmarks, mutes, read flags, private notes and the keyword watchlist
are stored in `window.localStorage`, scoped by household **and** signed-in user,
and never leave the device.

Because storing only incident ids would lose a followed or bookmarked event the
moment it drops off the live feed, Hearth also keeps a **bounded local history**
(up to 200 snapshots, most-recent first). Each snapshot stores the incident's
full details plus a `lastSeenAt` timestamp; whether an entry is still "current"
is derived from the live feed at render time, never stored, so "previously seen"
(offline/no-longer-live) is clearly distinct from current. A "History" filter
and a "Clear history" action are provided, and history is included in both
export formats (notes still opt-in). Persisted history is re-validated on load:
every outbound link is re-checked against the trusted-host allowlist, keys must
match their snapshot id, and unusable entries are dropped.

Notes are private: excluded from both export formats by default, included only
when the user ticks "include my private notes".

## Tests

Offline fixtures in `tests/emergency-incidents/fixtures/` drive the normalisation,
de-duplication, grouping, link-safety, store-isolation, history, export and
route tests. No test reaches the network.

## Reference

The interaction model (grouped top issues, searchable evidence with dates,
regional filter, personal watchlist, follow/mute/read/bookmark/note state,
history snapshots, and notes-opt-in export) is adapted from the *Global Threat
Desk* watch-desk concept, re-implemented from scratch for Hearth's design
system; no third-party code or assets were copied. USGS and NASA data are public
domain; UK Power Networks data is CC BY 4.0 — all are attributed inline on the
page.
